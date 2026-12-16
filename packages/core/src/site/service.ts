// Anlagenbaum lesen und speichern (WS `site`), Werte der Anlage jede Sekunde neu (WS `site.live`)
import type { Clock, TimerHandle } from "@voltgate/sdk";
import { HttpError } from "@voltgate/sdk/internal";
import type { Site, SiteLive, SitePutBody } from "@voltgate/sdk/schema";
import type { DatapointStore } from "../devices/datapoints.js";
import type { DeviceManager } from "../devices/device-registry.js";
import type { CoreLogger } from "../logger.js";
import type { EventHub } from "../server/events.js";
import { computeLive } from "./live.js";
import type { SiteRepo } from "./site-repo.js";
import { SiteTree } from "./site-tree.js";

export const SITE_TOPIC = "site";
export const SITE_LIVE_TOPIC = "site.live";
export const LIVE_INTERVAL_MS = 1000;

export interface SiteServiceOptions {
  repo: SiteRepo;
  devices: DeviceManager;
  events: EventHub;
  clock: Clock;
  logger: CoreLogger;
}

export class SiteService {
  private current: Site;
  private last: SiteLive | undefined;
  private lastKey = "";
  private timer: TimerHandle | null = null;

  constructor(private readonly opts: SiteServiceOptions) {
    this.current = opts.repo.get();
    opts.events.register(SITE_TOPIC, () => this.current);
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
    return this.current;
  }

  tree(): SiteTree {
    return new SiteTree(this.current.nodes);
  }

  /** Prüft und speichert den ganzen Baum; 409 bei veralteter Version, 422 mit Fehlern pro Knoten */
  put(body: SitePutBody): Site {
    const issues = new SiteTree(body.nodes).validate(this.deviceLookup());
    if (issues.length > 0) {
      const first = issues[0];
      throw new HttpError(422, "site-invalid", `Invalid site: ${first?.node} ${first?.code}`, {
        issues,
      });
    }
    const saved = this.opts.repo.save(body.version, body.nodes, this.opts.clock.now());
    if (!saved) {
      const version = this.opts.repo.get().version;
      throw new HttpError(409, "site-conflict", "Site was changed meanwhile", { version });
    }
    this.current = saved;
    this.opts.logger.info("site saved", { version: saved.version, nodes: saved.nodes.length });
    this.opts.events.publish(SITE_TOPIC, saved);
    this.tick();
    return saved;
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

  private compute(): SiteLive {
    const datapoints: DatapointStore = this.opts.devices.datapoints;
    const read = (device: string, capability: string, key: string) =>
      datapoints.entries({ device, capability }).find((entry) => entry.key === key);
    return computeLive(this.current.nodes, read, this.opts.clock.now());
  }

  private deviceLookup() {
    const provides = new Map(this.opts.devices.list().map((d) => [d.id, d.provides]));
    return (id: string) => provides.get(id);
  }
}
