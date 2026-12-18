// Adresssuche für Haus › Standort über Nominatim: Cache, Drosselung, nie die Adresse im Log
import type { Clock } from "@voltgate/sdk";
import { HttpError, realFloor } from "@voltgate/sdk/internal";
import { fetchBytes } from "@voltgate/sdk/internal/node";
import type { GeocodeHit } from "@voltgate/sdk/schema";
import type { CoreLogger } from "../logger.js";

const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const CACHE_MAX = 200;
/** Nominatim erlaubt höchstens eine Anfrage je Sekunde und Anwendung */
const MIN_GAP_MS = 1000;
const TIMEOUT_MS = 10_000;
const MAX_BYTES = 1024 * 1024;
const MAX_HITS = 5;
const LABEL_MAX = 200;

export interface GeocodeOptions {
  /** `geocodeUrl` aus config.json; leer = Suche aus */
  url: string;
  /** Kennung für den User-Agent, z. B. `voltgate/0.9.0` */
  version: string;
  clock: Clock;
  logger: CoreLogger;
  fetch?: typeof fetch;
}

interface CacheEntry {
  at: number;
  hits: GeocodeHit[];
}

/** Treffer aus der Antwort von Nominatim (`format=jsonv2`); unbrauchbare Einträge fallen weg */
export function parseNominatim(json: unknown): GeocodeHit[] {
  if (!Array.isArray(json)) throw new Error("Antwort ist keine Liste");
  return json.flatMap((item) => hitOf(item)).slice(0, MAX_HITS);
}

function hitOf(item: unknown): GeocodeHit[] {
  if (typeof item !== "object" || item === null) return [];
  const raw = item as { lat?: unknown; lon?: unknown; display_name?: unknown; address?: unknown };
  const lat = Number(raw.lat);
  const lon = Number(raw.lon);
  const inRange = Math.abs(lat) <= 90 && Math.abs(lon) <= 180;
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || !inRange) return [];
  if (typeof raw.display_name !== "string") return [];
  const label = raw.display_name.slice(0, LABEL_MAX);
  return [{ label, lat, lon, countryCode: countryOf(raw.address) }];
}

function countryOf(address: unknown): string | null {
  if (typeof address !== "object" || address === null) return null;
  const code = (address as { country_code?: unknown }).country_code;
  return typeof code === "string" && code !== "" ? code.toLowerCase() : null;
}

/** Cache-Schlüssel: Sprache und Suchtext ohne Unterschied bei Groß-/Kleinschreibung und Leerraum */
export function geocodeKey(q: string, lang: string): string {
  return `${lang}|${q.trim().toLowerCase().replace(/\s+/g, " ")}`;
}

/** Sprache aus `Accept-Language` (erster Eintrag), sonst `en` */
export function geocodeLanguage(header: string | undefined): string {
  const first = header?.split(",")[0]?.split(";")[0]?.trim() ?? "";
  return /^[a-z]{2,3}(-[a-z0-9]{2,8})*$/i.test(first) ? first.toLowerCase() : "en";
}

export class GeocodeService {
  private readonly cache = new Map<string, CacheEntry>();
  private queue: Promise<unknown> = Promise.resolve();
  private lastAt = Number.NEGATIVE_INFINITY;

  constructor(private readonly opts: GeocodeOptions) {}

  get enabled(): boolean {
    return this.opts.url !== "";
  }

  /** Treffer für `q`; wirft 503 `geocode-disabled` bzw. 502 `geocode-failed` */
  async search(q: string, lang: string): Promise<GeocodeHit[]> {
    if (!this.enabled) {
      throw new HttpError(503, "geocode-disabled", "Address search is not configured");
    }
    const key = geocodeKey(q, lang);
    const cached = this.fromCache(key);
    if (cached) return this.logged(cached, true, this.opts.clock.now());
    return this.enqueue(async () => {
      // Gleiche Anfrage kann während der Wartezeit fertig geworden sein
      const again = this.fromCache(key);
      if (again) return this.logged(again, true, this.opts.clock.now());
      const started = this.opts.clock.now();
      const hits = await this.request(q, lang);
      this.store(key, hits);
      return this.logged(hits, false, started);
    });
  }

  private fromCache(key: string): GeocodeHit[] | undefined {
    const entry = this.cache.get(key);
    if (!entry) return undefined;
    if (this.opts.clock.now() - entry.at < CACHE_TTL_MS) return entry.hits;
    this.cache.delete(key);
    return undefined;
  }

  private store(key: string, hits: GeocodeHit[]): void {
    this.cache.delete(key);
    this.cache.set(key, { at: this.opts.clock.now(), hits });
    // Map behält die Einfügereihenfolge: der älteste Eintrag steht vorn
    while (this.cache.size > CACHE_MAX) {
      const oldest = this.cache.keys().next().value;
      if (oldest === undefined) break;
      this.cache.delete(oldest);
    }
  }

  private logged(hits: GeocodeHit[], cached: boolean, started: number): GeocodeHit[] {
    const durationMs = this.opts.clock.now() - started;
    this.opts.logger.info("geocode", { results: hits.length, cached, durationMs });
    return hits;
  }

  /** Anfragen nacheinander, mit Abstand; der Fehler geht an den Aufrufer, die Kette läuft weiter */
  private enqueue<T>(task: () => Promise<T>): Promise<T> {
    const run = this.queue.then(async () => {
      await this.throttle();
      try {
        return await task();
      } finally {
        this.lastAt = this.opts.clock.now();
      }
    });
    this.queue = run.catch(() => undefined);
    return run;
  }

  /** Mindestens 1 s seit der letzten Anfrage, im Zeitraffer 1 s echte Zeit */
  private async throttle(): Promise<void> {
    const { clock } = this.opts;
    const wait = this.lastAt + realFloor(clock, MIN_GAP_MS) - clock.now();
    if (wait > 0) await new Promise<void>((done) => clock.setTimeout(done, wait));
  }

  private async request(q: string, lang: string): Promise<GeocodeHit[]> {
    try {
      const bytes = await fetchBytes(this.searchUrl(q, lang), this.fetchOptions(lang));
      return parseNominatim(JSON.parse(new TextDecoder().decode(bytes)));
    } catch (err) {
      throw this.failed(err);
    }
  }

  private searchUrl(q: string, lang: string): string {
    const url = new URL(`${this.opts.url.replace(/\/+$/, "")}/search`);
    const params = { format: "jsonv2", addressdetails: "1", limit: String(MAX_HITS) };
    for (const [name, value] of Object.entries(params)) url.searchParams.set(name, value);
    url.searchParams.set("accept-language", lang);
    url.searchParams.set("q", q);
    return url.toString();
  }

  private fetchOptions(lang: string) {
    const userAgent = `voltgate/${this.opts.version} (+https://github.com/voltgate/voltgate)`;
    const headers = { "user-agent": userAgent, "accept-language": lang };
    return { fetch: this.opts.fetch, timeoutMs: TIMEOUT_MS, maxBytes: MAX_BYTES, headers };
  }

  /**
   * Fehler ohne URL und Suchtext: Die Meldung von `fetchBytes` nennt die URL samt `q`, deshalb
   * gehen nur Status bzw. Art des Fehlers ins Log und nichts als `cause` weiter.
   */
  private failed(err: unknown): HttpError {
    const details = err instanceof HttpError ? err.details : { reason: "invalid-response" };
    const { status, reason } = details as { status?: number; reason?: string };
    const fields = status === undefined ? { reason: reason ?? "network" } : { status };
    this.opts.logger.warn("geocode failed", { ...fields, code: "geocode-failed" });
    return new HttpError(502, "geocode-failed", "Address search failed", fields);
  }
}
