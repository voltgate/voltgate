// Index eines Katalogs laden: `index.json` und `index.json.minisig` von der URL, Signatur mit dem
// Key des Katalogs geprüft, dann gegen das Schema; Cache 10 min, nach einem Fehler 2 min
import type { Clock } from "@voltgate/sdk";
import {
  errorMessage,
  formatIssues,
  HttpError,
  parseMinisignPublicKey,
  keyIdHex,
  schemaIssues,
} from "@voltgate/sdk/internal";
import { fetchBytes, verifyMinisignNode, type FetchOptions } from "@voltgate/sdk/internal/node";
import { CatalogIndex, type CatalogInfo } from "@voltgate/sdk/schema";
import { AddonError } from "../addons/errors.js";
import type { CoreLogger } from "../logger.js";
import type { CatalogRecord } from "./catalogs-repo.js";

const INDEX_LIMIT = 5 * 1024 * 1024;
const TTL_MS = 600_000;
const ERROR_TTL_MS = 120_000;

/** Lädt und prüft einen Index; jeder Fehler wird `catalog-invalid` bzw. `download-failed` */
export async function fetchCatalogIndex(
  url: string,
  publicKey: string | null,
  opts: FetchOptions = {},
): Promise<CatalogIndex> {
  if (!publicKey) {
    const reason = `no public key configured for catalog ${url}`;
    throw new AddonError("catalog-invalid", reason, { url, reason });
  }
  const limits = { ...opts, maxBytes: INDEX_LIMIT };
  const [data, signature] = await Promise.all([
    fetchBytes(url, limits),
    fetchBytes(`${url}.minisig`, limits),
  ]);
  return verifyCatalogIndex(data, new TextDecoder().decode(signature), publicKey, url);
}

/** Signatur zuerst, dann JSON, Schema und eindeutige Ids */
export function verifyCatalogIndex(
  data: Uint8Array,
  signatureText: string,
  publicKey: string,
  url: string,
): CatalogIndex {
  try {
    verifyMinisignNode(data, signatureText, publicKey);
    const parsed: unknown = JSON.parse(new TextDecoder().decode(data));
    const issues = schemaIssues(CatalogIndex, parsed);
    if (issues.length > 0) throw new Error(formatIssues(issues));
    assertUniqueIds(parsed as CatalogIndex);
    return parsed as CatalogIndex;
  } catch (err) {
    const reason = errorMessage(err);
    throw new AddonError("catalog-invalid", `Catalog ${url} rejected: ${reason}`, { url, reason });
  }
}

function assertUniqueIds(index: CatalogIndex): void {
  const seen = new Set<string>();
  for (const { id } of index.entries) {
    if (seen.has(id)) throw new Error(`entry ${id} occurs more than once`);
    seen.add(id);
  }
}

interface CacheEntry {
  url: string;
  publicKey: string | null;
  index: CatalogIndex | null;
  error: string | null;
  fetchedAt: number | null;
  expires: number;
}

export interface CatalogSourceOptions {
  clock: Clock;
  logger: CoreLogger;
  fetch?: typeof fetch;
}

/** Zwischenspeicher der Indizes je Katalog; gleichzeitige Abrufe teilen sich einen */
export class CatalogSource {
  private readonly cache = new Map<string, CacheEntry>();
  private readonly pending = new Map<string, Promise<CacheEntry>>();

  constructor(private readonly opts: CatalogSourceOptions) {}

  /** Index des Katalogs oder `null` mit gemerktem Fehler */
  async index(catalog: CatalogRecord, refresh = false): Promise<CatalogIndex | null> {
    return (await this.entry(catalog, refresh)).index;
  }

  /** Lädt und prüft sofort; wirft den Fehler (z. B. beim Hinzufügen eines Katalogs) */
  async verify(catalog: CatalogRecord): Promise<CatalogIndex> {
    const entry = await this.entry(catalog, true);
    if (entry.index) return entry.index;
    const reason = entry.error ?? `catalog ${catalog.url} unavailable`;
    throw new AddonError("catalog-invalid", reason, { url: catalog.url, reason });
  }

  /** Zustand aus dem Cache, ohne zu laden */
  info(catalog: CatalogRecord): CatalogInfo {
    const entry = this.cached(catalog);
    return {
      id: catalog.id,
      url: catalog.url,
      tier: catalog.tier,
      keyId: keyIdOf(catalog.publicKey),
      state: entry === null ? "unknown" : entry.index ? "ok" : "error",
      error: entry?.error ?? null,
      fetchedAt: entry?.fetchedAt ?? null,
      entries: entry?.index?.entries.length ?? 0,
    };
  }

  /** Zuletzt geladener Index ohne Abruf (auch abgelaufen), z. B. für Updates in der Addon-Liste */
  cachedIndex(catalog: CatalogRecord): CatalogIndex | null {
    return this.cached(catalog)?.index ?? null;
  }

  forget(id: string): void {
    this.cache.delete(id);
  }

  private entry(catalog: CatalogRecord, refresh: boolean): Promise<CacheEntry> {
    const cached = this.cached(catalog);
    if (!refresh && cached && this.opts.clock.now() < cached.expires) {
      return Promise.resolve(cached);
    }
    const running = this.pending.get(catalog.id);
    if (running) return running;
    const load = this.load(catalog).finally(() => this.pending.delete(catalog.id));
    this.pending.set(catalog.id, load);
    return load;
  }

  /** Eintrag nur, wenn URL und Key noch zum Katalog passen */
  private cached(catalog: CatalogRecord): CacheEntry | null {
    const entry = this.cache.get(catalog.id);
    if (!entry || entry.url !== catalog.url || entry.publicKey !== catalog.publicKey) return null;
    return entry;
  }

  private async load(catalog: CatalogRecord): Promise<CacheEntry> {
    const now = this.opts.clock.now();
    const base = { url: catalog.url, publicKey: catalog.publicKey, fetchedAt: now };
    try {
      const index = await fetchCatalogIndex(catalog.url, catalog.publicKey, {
        fetch: this.opts.fetch,
      });
      return this.store(catalog.id, { ...base, index, error: null, expires: now + TTL_MS });
    } catch (err) {
      if (!(err instanceof HttpError)) throw err;
      this.opts.logger.warn("catalog unavailable", { catalog: catalog.id, error: err.message });
      const failed = { ...base, index: null, error: err.message, expires: now + ERROR_TTL_MS };
      return this.store(catalog.id, failed);
    }
  }

  private store(id: string, entry: CacheEntry): CacheEntry {
    this.cache.set(id, entry);
    return entry;
  }
}

function keyIdOf(publicKey: string | null): string | null {
  if (!publicKey) return null;
  try {
    return keyIdHex(parseMinisignPublicKey(publicKey).keyId);
  } catch {
    // Ungültiger Key aus config.json: ohne Key-ID anzeigen, der Abruf meldet den Fehler
    return null;
  }
}
