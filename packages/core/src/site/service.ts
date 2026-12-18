// Abgeleiteter Anlagenbaum (WS `site`) aus Geräten, Stromkreisen und Netzgrenzen; Werte der Anlage
// jede Sekunde neu (WS `site.live`)
import type { Clock, TimerHandle } from "@voltgate/sdk";
import type { Site, SiteLive, SiteNode } from "@voltgate/sdk/schema";
import type { AssetRepo } from "../assets/asset-repo.js";
import type { DatapointStore } from "../devices/datapoints.js";
import type { DeviceManager } from "../devices/device-registry.js";
import type { HouseRepo } from "../house/house-repo.js";
import type { EventHub } from "../server/events.js";
import { deriveNodes } from "./derive.js";
import { computeLive } from "./live.js";
import { SiteTree } from "./site-tree.js";

export const SITE_TOPIC = "site";
export const SITE_LIVE_TOPIC = "site.live";
export const LIVE_INTERVAL_MS = 1000;

export interface SiteServiceOptions {
  assets: AssetRepo;
  house: HouseRepo;
  devices: DeviceManager;
  events: EventHub;
  clock: Clock;
}

export class SiteService {
  private derived: SiteNode[] | null = null;
  private siteKey = "";
  private last: SiteLive | undefined;
  private lastKey = "";
  private timer: TimerHandle | null = null;

  constructor(private readonly opts: SiteServiceOptions) {
    opts.events.register(SITE_TOPIC, () => this.get());
    opts.events.register(SITE_LIVE_TOPIC, () => this.live());
  }

  start(): void {
    this.timer ??= this.opts.clock.setInterval(() => this.tick(), LIVE_INTERVAL_MS);
  }

  stop(): void {
    this.timer?.cancel();
    this.timer = null;
  }

  get(): Site {
    return { nodes: this.current() };
  }

  tree(): SiteTree {
    return new SiteTree(this.current());
  }

  /** Neu ableiten (nach Änderungen an Haus, Geräten oder Addons); veröffentlicht bei Änderung */
  refresh(): void {
    this.derived = this.derive();
    const site = this.get();
    const key = JSON.stringify(site);
    if (key === this.siteKey) return;
    this.siteKey = key;
    this.opts.events.publish(SITE_TOPIC, site);
    this.tick();
  }

  /** Aktuelle Werte (für Snapshot und Tests) */
  live(): SiteLive {
    return this.last ?? this.compute();
  }

  /** Neu berechnen; veröffentlichen nur bei Änderung (ohne Zeitstempel) */
  tick(): void {
    const live = this.compute();
    const key = JSON.stringify({ home: live.home, nodes: live.nodes });
    this.last = live;
    if (key === this.lastKey) return;
    this.lastKey = key;
    this.opts.events.publish(SITE_LIVE_TOPIC, live);
  }

  private current(): SiteNode[] {
    if (!this.derived) {
      this.derived = this.derive();
      this.siteKey = JSON.stringify({ nodes: this.derived });
    }
    return this.derived;
  }

  private derive(): SiteNode[] {
    const { assets, house, devices } = this.opts;
    const provides = devices.providesMap();
    return deriveNodes({
      ...{ assets: assets.list(), circuits: house.circuits(), grid: house.grid() },
      provides: (id) => provides.get(id),
    });
  }

  private compute(): SiteLive {
    const datapoints: DatapointStore = this.opts.devices.datapoints;
    const read = (device: string, capability: string, key: string) =>
      datapoints.entries({ device, capability }).find((entry) => entry.key === key);
    return computeLive(this.current(), read, this.opts.clock.now());
  }
}
