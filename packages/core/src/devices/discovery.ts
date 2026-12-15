// Discovery: mDNS-Suche für die Service-Typen aktiver Addons, Erkennung im Addon
// (`discover.identify`, `discover.scan`) und die Inbox ohne bekannte und ignorierte Geräte
import type { Clock, TimerHandle } from "@voltgate/sdk";
import { errorMessage, HttpError } from "@voltgate/sdk/internal";
import type {
  DiscoveredDevice,
  DiscoveryEntry,
  DiscoveryList,
  IdentifyResult,
  MdnsService,
  ScanResult,
} from "@voltgate/sdk/schema";
import { createHash } from "node:crypto";
import type { AddonManager } from "../addons/manager.js";
import type { SettingsRepo } from "../db/settings-repo.js";
import type { CoreLogger } from "../logger.js";
import type { EventHub } from "../server/events.js";
import type { MdnsBrowser } from "./mdns.js";

export const DISCOVERY_TOPIC = "discovery";
const IGNORED_KEY = "discovery.ignored";
const SCAN_INTERVAL_MS = 10 * 60_000;
const MDNS_WINDOW_MS = 3_000;
const SCAN_TIMEOUT_MS = 30_000;

export interface DiscoveryOptions {
  addons: Pick<AddonManager, "store" | "host">;
  /** Adressen (`host`, `mac`) angelegter Geräte, kleingeschrieben */
  knownAddresses: () => Set<string>;
  browser: MdnsBrowser;
  settings: SettingsRepo;
  events: EventHub;
  clock: Clock;
  logger: CoreLogger;
}

/** Addon mit Discovery laut Manifest */
interface Source {
  id: string;
  mdns: string[];
  scan: boolean;
}

interface Found {
  addon: string;
  device: DiscoveredDevice;
}

export class DiscoveryService {
  private found = new Map<string, DiscoveryEntry>();
  private running: Promise<void> | null = null;
  private lastScan: number | null = null;
  private timer: TimerHandle | null = null;

  constructor(private readonly opts: DiscoveryOptions) {
    opts.events.register(DISCOVERY_TOPIC, () => this.list());
  }

  /** Sucht sofort und danach alle 10 min */
  start(): void {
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
    const entries = [...this.found.values()].filter(
      (entry) => !ignored.has(entry.id) && !isKnown(entry, known),
    );
    return { entries, scanning: this.running !== null, lastScan: this.lastScan };
  }

  /** Startet eine Suche bzw. wartet auf die laufende */
  async scan(): Promise<DiscoveryList> {
    if (!this.running) {
      this.running = this.run().finally(() => {
        this.running = null;
        this.publish();
      });
      this.publish();
    }
    await this.running;
    return this.list();
  }

  /** Blendet den Eintrag dauerhaft aus (gespeichert in `settings`) */
  ignore(id: string): DiscoveryList {
    if (!this.found.has(id)) throw new HttpError(404, "discovery-not-found", `No entry ${id}`);
    const ignored = new Set(this.ignored()).add(id);
    this.opts.settings.set(IGNORED_KEY, [...ignored]);
    this.opts.logger.info("discovery entry ignored", { entry: id });
    this.publish();
    return this.list();
  }

  publish(): void {
    this.opts.events.publish(DISCOVERY_TOPIC, this.list());
  }

  /** Fehlergrenze der automatischen Suche */
  private trigger(): void {
    this.scan().catch((err: unknown) =>
      this.opts.logger.warn("discovery failed", { error: errorMessage(err) }),
    );
  }

  private async run(): Promise<void> {
    const sources = await this.sources();
    const found = [...(await this.mdnsDevices(sources)), ...(await this.scanDevices(sources))];
    const now = this.opts.clock.now();
    const next = new Map<string, DiscoveryEntry>();
    for (const { addon, device } of found) {
      const id = entryId(addon, device);
      const firstSeen = this.found.get(id)?.found ?? now;
      next.set(id, { ...device, details: device.details ?? {}, id, addon, found: firstSeen });
    }
    this.found = next;
    this.lastScan = this.opts.clock.now();
    this.opts.logger.info("discovery finished", { found: next.size });
  }

  /** Aktive Addons mit Discovery, die laufen (beim Start wird auf sie gewartet) */
  private async sources(): Promise<Source[]> {
    const { store, host } = this.opts.addons;
    const sources: Source[] = [];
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

  private async mdnsDevices(sources: Source[]): Promise<Found[]> {
    const types = [...new Set(sources.flatMap((source) => source.mdns))];
    if (types.length === 0) return [];
    const services = await this.opts.browser.search(types, MDNS_WINDOW_MS);
    const found: Found[] = [];
    for (const service of services) {
      for (const source of sources.filter((each) => each.mdns.includes(service.type))) {
        const device = await this.identify(source.id, service);
        if (device) found.push({ addon: source.id, device });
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

  private async scanDevices(sources: Source[]): Promise<Found[]> {
    const found: Found[] = [];
    for (const source of sources.filter((each) => each.scan)) {
      try {
        const host = this.opts.addons.host;
        const result = await host.call<ScanResult>(source.id, "discover.scan", {}, SCAN_TIMEOUT_MS);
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

function sourceOf(id: string, discovery: { mdns?: string[]; scan?: boolean }): Source {
  return { id, mdns: discovery.mdns ?? [], scan: discovery.scan ?? false };
}

/** Gleich für dasselbe Gerät: Addon, Typ und MAC (sonst Host) */
export function entryId(addon: string, device: DiscoveredDevice): string {
  const address = (device.mac ?? device.host).toLowerCase();
  return createHash("sha256")
    .update(`${addon}|${device.type}|${address}`)
    .digest("hex")
    .slice(0, 16);
}

function isKnown(entry: DiscoveryEntry, known: Set<string>): boolean {
  if (known.has(entry.host.toLowerCase())) return true;
  return entry.mac !== undefined && known.has(normalizeMac(entry.mac));
}

/** `AA-BB-CC-DD-EE-FF`, `aa:bb:…` und `aabb…` vergleichbar machen */
export function normalizeMac(mac: string): string {
  return mac.toLowerCase().replace(/[^0-9a-f]/g, "");
}
