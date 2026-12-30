// Quellen der Core-Ereignisse: Sitzungen, Läufe der Verbraucher, Gerät nicht erreichbar, Regelung
// pausiert, Update, Addon-Fehler
import type { Clock, TimerHandle } from "@voltgate/sdk";
import { errorMessage } from "@voltgate/sdk/internal";
import type { DeviceInfo, Reason } from "@voltgate/sdk/schema";
import type { RuntimeStatus } from "../addons/supervisor.js";
import type { HostListener } from "../addons/worker-host.js";
import type { SettingsRepo } from "../db/settings-repo.js";
import type { SessionRecord } from "../history/sessions.js";
import type { CoreLogger } from "../logger.js";
import type { EventBus } from "./bus.js";
import { DeviceMonitor, type DeviceMonitorDeps } from "./device-monitor.js";
import { RunMonitor, type RunMonitorDeps } from "./run-monitor.js";

/** Pause gilt als Ereignis erst, wenn die Verbraucher im sicheren Zustand sind (wie `holdAfterStale`) */
export const PAUSED_AFTER_MS = 60_000;
const UPDATE_FIRST_MS = 5 * 60_000;
const UPDATE_EVERY_MS = 6 * 3_600_000;
const UPDATE_KEY = "events.updateAnnounced";

export interface EventSourceDeps {
  bus: EventBus;
  clock: Clock;
  logger: CoreLogger;
  settings: SettingsRepo;
  devices: { list(): DeviceInfo[] } & RunMonitorDeps["devices"];
  control: { pause(): Reason | null } & RunMonitorDeps["control"];
  assets: DeviceMonitorDeps["assets"];
  notifications: RunMonitorDeps["notifications"];
  platform: { info(): Promise<{ updateAvailable: boolean; latest: { version: string } | null }> };
  host: { listen(listener: HostListener): () => void };
}

export class CoreEventSources {
  private readonly monitor: DeviceMonitor;
  /** Läufe der Verbraucher (für die Karte „Benachrichtigungen“) */
  readonly runs: RunMonitor;
  private readonly cleanups: (() => void)[] = [];
  private readonly timers: TimerHandle[] = [];
  private pausedSince: number | null = null;
  private pauseReported = false;
  private readonly failed = new Set<string>();

  constructor(private readonly deps: EventSourceDeps) {
    this.monitor = new DeviceMonitor(deps);
    this.runs = new RunMonitor(deps);
  }

  start(): void {
    this.monitor.start();
    this.runs.start();
    this.cleanups.push(this.deps.control.onCycle(() => this.checkPause()));
    this.cleanups.push(
      this.deps.host.listen({ status: (id, status) => this.addonStatus(id, status) }),
    );
    const { clock } = this.deps;
    this.timers.push(clock.setTimeout(() => void this.checkUpdate(), UPDATE_FIRST_MS));
    this.timers.push(clock.setInterval(() => void this.checkUpdate(), UPDATE_EVERY_MS));
  }

  stop(): void {
    this.monitor.stop();
    this.runs.stop();
    this.cleanups.splice(0).forEach((cleanup) => cleanup());
    this.timers.splice(0).forEach((timer) => timer.cancel());
  }

  /** `control.paused` einmal pro Ausfall des Netzwerts, sobald die Pause 60 s dauert */
  private checkPause(): void {
    const pause = this.deps.control.pause();
    const now = this.deps.clock.now();
    if (pause?.key !== "core.reason.gridStale") {
      this.pausedSince = null;
      this.pauseReported = false;
      return;
    }
    this.pausedSince ??= now;
    if (this.pauseReported || now - this.pausedSince < PAUSED_AFTER_MS) return;
    this.pauseReported = true;
    const text = { key: "core.event.controlPaused", params: pause.params ?? {} };
    this.deps.bus.emit("core", "control.paused", text, { ...pause.params });
  }

  /** `addon.failed` beim Wechsel nach `failed` */
  private addonStatus(id: string, status: RuntimeStatus | null): void {
    if (status?.state !== "failed") return void this.failed.delete(id);
    if (this.failed.has(id)) return;
    this.failed.add(id);
    const text = { key: "core.event.addonFailed", params: { addon: id } };
    this.deps.bus.emit("core", "addon.failed", text, { addon: id, error: status.error });
  }

  /** Fehlergrenze: `update.available` einmal pro neuer Version (auch über Neustarts) */
  private async checkUpdate(): Promise<void> {
    try {
      const info = await this.deps.platform.info();
      const version = info.latest?.version;
      if (!info.updateAvailable || !version) return;
      if (this.deps.settings.get<string | null>(UPDATE_KEY, null) === version) return;
      this.deps.settings.set(UPDATE_KEY, version);
      const text = { key: "core.event.updateAvailable", params: { version } };
      this.deps.bus.emit("core", "update.available", text, { version });
    } catch (err) {
      this.deps.logger.warn("update check for events failed", { error: errorMessage(err) });
    }
  }
}

/** `session.started` bzw. `session.ended` aus der Historie */
export function emitSession(bus: EventBus, kind: "started" | "ended", record: SessionRecord): void {
  const energy = Math.round(record.energy / 100) / 10;
  const params = { consumer: record.name, energy };
  const key = kind === "started" ? "core.event.sessionStarted" : "core.event.sessionEnded";
  const { id, consumer, name, start, end, solar, cost } = record;
  bus.emit(
    "core",
    `session.${kind}`,
    { key, params },
    {
      ...{ session: id, consumer, name, kind: record.kind, start, end },
      ...{ energy: Math.round(record.energy), solar: Math.round(solar), cost },
    },
    [consumer],
  );
}
