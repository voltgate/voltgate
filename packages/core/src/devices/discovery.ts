// Discovery: eine mDNS-Suche für die Service-Typen laufender Addons, installierter inaktiver Addons
// und der Katalog-Angebote. Laufende Addons erkennen Geräte (`discover.identify`, `discover.scan`),
// für die übrigen Treffer entstehen Vorschläge („Addon installieren“ bzw. „Addon aktivieren“).
// Die Inbox blendet bekannte und ignorierte Geräte aus.
import type { Clock, TimerHandle } from "@voltgate/sdk";
import { errorMessage, HttpError, realFloor } from "@voltgate/sdk/internal";
import type {
  DiscoveredDevice,
  DiscoveryEntry,
  DiscoveryList,
  DiscoveryServiceRef,
  DiscoverySuggestion,
  IdentifyResult,
  MdnsService,
  ScanResult,
} from "@voltgate/sdk/schema";
import type { AddonManager } from "../addons/manager.js";
import type { DiscoveryOffer } from "../catalog/device-types.js";
import type { SettingsRepo } from "../db/settings-repo.js";
import type { CoreLogger } from "../logger.js";
import type { EventHub } from "../server/events.js";
import {
  inactiveSources,
  matchesType,
  normalizedTypes,
  offerSignature,
  offerSources,
  searchTypes,
  shortHash,
  signatureOf,
  suggestionsFor,
  type RunningSource,
  type SuggestionSource,
} from "./discovery-suggestions.js";
import type { MdnsBrowser } from "./mdns.js";

export const DISCOVERY_TOPIC = "discovery";
const IGNORED_KEY = "discovery.ignored";
const SCAN_INTERVAL_MS = 10 * 60_000;
const MDNS_WINDOW_MS = 3_000;
const SCAN_TIMEOUT_MS = 30_000;
/** Echte Zeit, die `discover.scan` im Zeitraffer mindestens bekommt (UDP-Probe plus Reverse-DNS) */
const MIN_REAL_SCAN_MS = 10_000;

export interface DiscoveryOptions {
  addons: Pick<AddonManager, "store" | "host">;
  /** Adressen (`host`, `mac`) angelegter Geräte, kleingeschrieben */
  knownAddresses: () => Set<string>;
  /** Addons aus den Katalogen mit mDNS-Typen (aus dem Cache, ohne Netzabruf) */
  offers?: () => DiscoveryOffer[];
  browser: MdnsBrowser;
  settings: SettingsRepo;
  events: EventHub;
  clock: Clock;
  logger: CoreLogger;
}

interface Found {
  addon: string;
  device: DiscoveredDevice;
  service?: DiscoveryServiceRef;
}

/** Was eine Suche zusammenträgt */
interface SearchResult {
  found: Found[];
  services: MdnsService[];
  running: RunningSource[];
  candidates: SuggestionSource[];
  offers: string;
}

export class DiscoveryService {
  private found = new Map<string, DiscoveryEntry>();
  private suggestions = new Map<string, DiscoverySuggestion>();
  private running: Promise<void> | null = null;
  /** Weitere Suche nach der laufenden (höchstens eine) */
  private queued: Promise<void> | null = null;
  private lastScan: number | null = null;
  private timer: TimerHandle | null = null;
  /** Laufende Addons mit Discovery beim letzten Vergleich */
  private runningSignature = "";
  /** Angebote der Kataloge bei der letzten Suche */
  private searchedOffers = "";

  constructor(private readonly opts: DiscoveryOptions) {
    // Nur Admins: Funde können persönliche Vorbelegungen enthalten (z. B. die E-Mail eines Kontos)
    opts.events.register(DISCOVERY_TOPIC, { snapshot: () => this.list(), scope: "admin" });
  }

  /** Sucht sofort und danach alle 10 min */
  start(): void {
    this.runningSignature = signatureOf(this.runningIds());
    this.timer ??= this.opts.clock.setInterval(() => this.trigger(), SCAN_INTERVAL_MS);
    this.trigger();
  }

  stop(): void {
    this.timer?.cancel();
    this.timer = null;
    this.opts.browser.close();
  }

  list(): DiscoveryList {
    const ignored = new Set(this.ignored());
    const known = this.opts.knownAddresses();
    const running = new Set(this.runningIds());
    const entries = [...this.found.values()].filter(
      (entry) => !ignored.has(entry.id) && !isKnown(entry, known),
    );
    const suggestions = [...this.suggestions.values()].filter(
      (s) => !ignored.has(s.id) && !running.has(s.addon) && !isKnownService(s, known),
    );
    return { entries, suggestions, scanning: this.running !== null, lastScan: this.lastScan };
  }

  /** Neue Suche; läuft schon eine, wartet sie auf die danach folgende */
  async scan(): Promise<DiscoveryList> {
    await this.rescan();
    return this.list();
  }

  /** Blendet den Eintrag bzw. Vorschlag dauerhaft aus (gespeichert in `settings`) */
  ignore(id: string): DiscoveryList {
    if (!this.found.has(id) && !this.suggestions.has(id)) {
      throw new HttpError(404, "discovery-not-found", `No entry ${id}`);
    }
    const ignored = new Set(this.ignored()).add(id);
    this.opts.settings.set(IGNORED_KEY, [...ignored]);
    this.opts.logger.info("discovery entry ignored", { entry: id });
    this.publish();
    return this.list();
  }

  publish(): void {
    this.opts.events.publish(DISCOVERY_TOPIC, this.list());
  }

  /** Änderung an Addons: neu suchen, wenn sich die laufenden Addons mit Discovery ändern */
  addonsChanged(): void {
    if (!this.timer) return;
    const signature = signatureOf(this.runningIds());
    if (signature === this.runningSignature) return;
    this.runningSignature = signature;
    this.trigger("addons");
  }

  /** Neue Indizes: neu suchen, wenn die Kataloge andere mDNS-Typen anbieten als bei der Suche */
  offersChanged(): void {
    if (!this.timer || offerSignature(this.offers()) === this.searchedOffers) return;
    this.trigger("catalog");
  }

  /** Fehlergrenze der automatischen Suche */
  private trigger(reason?: "addons" | "catalog"): void {
    if (reason) this.opts.logger.info("discovery rescan", { reason });
    this.rescan().catch((err: unknown) =>
      this.opts.logger.warn("discovery failed", { error: errorMessage(err) }),
    );
  }

  /** Läuft eine Suche, folgt danach genau eine weitere */
  private rescan(): Promise<void> {
    if (!this.running) return this.begin();
    const next = () => {
      this.queued = null;
      return this.begin();
    };
    this.queued ??= this.running.then(next, next);
    return this.queued;
  }

  private begin(): Promise<void> {
    this.running = this.run().finally(() => {
      this.running = null;
      this.publish();
    });
    this.publish();
    return this.running;
  }

  private async run(): Promise<void> {
    const { found, services, running, candidates, offers } = await this.search();
    const now = this.opts.clock.now();
    this.found = this.toEntries(found, now);
    const firstSeen = (id: string) => this.suggestions.get(id)?.found ?? now;
    const next = suggestionsFor(services, running, candidates, firstSeen);
    this.suggestions = new Map(next.map((s) => [s.id, s]));
    this.searchedOffers = offers;
    this.lastScan = now;
    const counts = { found: this.found.size, suggestions: this.suggestions.size };
    this.opts.logger.info("discovery finished", counts);
  }

  /** Eine mDNS-Suche für alle Typen, Erkennung in den laufenden Addons, Vorschläge für den Rest */
  private async search(): Promise<SearchResult> {
    const running = await this.sources();
    const offers = this.offers();
    const candidates: SuggestionSource[] = [
      ...inactiveSources(this.opts.addons.store.list()),
      ...offerSources(offers),
    ];
    const services = await this.browse(searchTypes(running, candidates));
    const identified = await this.mdnsDevices(running, services);
    const found = [...identified, ...(await this.scanDevices(running))];
    return { found, services, running, candidates, offers: offerSignature(offers) };
  }

  private toEntries(found: Found[], now: number): Map<string, DiscoveryEntry> {
    const next = new Map<string, DiscoveryEntry>();
    for (const { addon, device, service } of found) {
      const id = entryId(addon, device);
      const firstSeen = this.found.get(id)?.found ?? now;
      const entry = { ...device, details: device.details ?? {}, id, addon, found: firstSeen };
      next.set(id, service ? { ...entry, service } : entry);
    }
    return next;
  }

  /** Aktive Addons mit Discovery, die laufen (beim Start wird auf sie gewartet) */
  private async sources(): Promise<RunningSource[]> {
    const { store, host } = this.opts.addons;
    const sources: RunningSource[] = [];
    for (const addon of store.list()) {
      const discovery = addon.manifest.discovery;
      if (!addon.enabled || !discovery) continue;
      const running = await host.whenRunning(addon.manifest.id).then(
        () => true,
        () => false,
      );
      if (running) sources.push(sourceOf(addon.manifest.id, discovery));
    }
    return sources;
  }

  /** Ids aktiver Addons mit Discovery, deren Worker gerade läuft */
  private runningIds(): string[] {
    const { store, host } = this.opts.addons;
    return store
      .list()
      .filter((addon) => addon.enabled && addon.manifest.discovery)
      .map((addon) => addon.manifest.id)
      .filter((id) => host.status(id)?.state === "running");
  }

  private offers(): DiscoveryOffer[] {
    return this.opts.offers?.() ?? [];
  }

  private async browse(types: string[]): Promise<MdnsService[]> {
    if (types.length === 0) return [];
    return this.opts.browser.search(types, MDNS_WINDOW_MS);
  }

  private async mdnsDevices(sources: RunningSource[], services: MdnsService[]): Promise<Found[]> {
    const found: Found[] = [];
    for (const service of services) {
      for (const source of sources.filter((each) => matchesType(each.mdns, service.type))) {
        const device = await this.identify(source.id, service);
        const ref = { type: service.type, name: service.name };
        if (device) found.push({ addon: source.id, device, service: ref });
      }
    }
    return found;
  }

  /** Fehler eines Addons betreffen nur dessen Treffer */
  private async identify(addon: string, service: MdnsService): Promise<DiscoveredDevice | null> {
    try {
      const host = this.opts.addons.host;
      const result = await host.call<IdentifyResult>(addon, "discover.identify", service);
      return result.device;
    } catch (err) {
      const fields = { addon, service: service.name, error: errorMessage(err) };
      this.opts.logger.warn("discovery identify failed", fields);
      return null;
    }
  }

  private async scanDevices(sources: RunningSource[]): Promise<Found[]> {
    const found: Found[] = [];
    for (const source of sources.filter((each) => each.scan)) {
      try {
        const host = this.opts.addons.host;
        const timeout = realFloor(this.opts.clock, SCAN_TIMEOUT_MS, MIN_REAL_SCAN_MS);
        const result = await host.call<ScanResult>(source.id, "discover.scan", {}, timeout);
        found.push(...result.devices.map((device) => ({ addon: source.id, device })));
      } catch (err) {
        const fields = { addon: source.id, error: errorMessage(err) };
        this.opts.logger.warn("discovery scan failed", fields);
      }
    }
    return found;
  }

  private ignored(): string[] {
    return this.opts.settings.get<string[]>(IGNORED_KEY, []);
  }
}

/** Typen kleingeschrieben: Treffer und Manifeste werden ohne Groß- und Kleinschreibung verglichen */
function sourceOf(id: string, discovery: { mdns?: string[]; scan?: boolean }): RunningSource {
  return { id, mdns: normalizedTypes(discovery.mdns ?? []), scan: discovery.scan ?? false };
}

/** Gleich für dasselbe Gerät: Addon, Typ und MAC (sonst Host) */
export function entryId(addon: string, device: DiscoveredDevice): string {
  const address = (device.mac ?? device.host).toLowerCase();
  return shortHash(`${addon}|${device.type}|${address}`);
}

function isKnown(entry: DiscoveryEntry, known: Set<string>): boolean {
  if (known.has(entry.host.toLowerCase())) return true;
  return entry.mac !== undefined && known.has(normalizeMac(entry.mac));
}

/** Ein Gerät mit dem Hostnamen oder einer der Adressen des Dienstes ist schon angelegt */
function isKnownService(suggestion: DiscoverySuggestion, known: Set<string>): boolean {
  const { host, addresses } = suggestion.service;
  return [host, ...addresses].some((address) => known.has(address.toLowerCase()));
}

/** `AA-BB-CC-DD-EE-FF`, `aa:bb:…` und `aabb…` vergleichbar machen */
export function normalizeMac(mac: string): string {
  return mac.toLowerCase().replace(/[^0-9a-f]/g, "");
}
