// `consumer.started` und `consumer.finished`: liest nach jedem Regelzyklus die Datenpunkte der
// Verbraucher, verfolgt ihre Läufe (`run-tracker.ts`), speichert den Stand und sendet die Ereignisse
import type { Clock } from "@voltgate/sdk";
import type { ConsumerList, ConsumerStatus, Reason, RunSettings } from "@voltgate/sdk/schema";
import type { SettingsRepo } from "../db/settings-repo.js";
import type { DatapointStore } from "../devices/datapoints.js";
import type { CoreLogger } from "../logger.js";
import type { EventBus } from "./bus.js";
import {
  runSourceOf,
  RunTracker,
  type RunChange,
  type RunInput,
  type RunRecord,
  type RunsState,
} from "./run-tracker.js";

/** Vorgaben für „Fertig“: höchstens so viel Leistung [W], so lange [min] */
export const DEFAULT_RUN_THRESHOLD_W = 10;
export const DEFAULT_RUN_DELAY_MIN = 5;

export const RUNS_KEY = "events.consumerRuns";
/** Während eines Laufs höchstens so oft schreiben */
const SAVE_EVERY_MS = 5 * 60_000;
const MINUTE_MS = 60_000;

export interface RunMonitorDeps {
  bus: EventBus;
  clock: Clock;
  logger: CoreLogger;
  settings: SettingsRepo;
  control: { consumers(): ConsumerList; onCycle(listener: () => void): () => void };
  devices: {
    providesMap(): ReadonlyMap<string, readonly string[]>;
    datapoints: Pick<DatapointStore, "entries">;
  };
  notifications: {
    /** Schwelle und Wartezeit je Gerät; eine Änderung gilt ab dem nächsten Zyklus */
    runSettings(asset: string): RunSettings;
    /** Beginn oder Ende eines Laufs, auch ohne Ereignis (z. B. abgesteckt) */
    runChanged(asset: string): void;
  };
}

export class RunMonitor {
  private readonly tracker = new RunTracker();
  private unsubscribe: (() => void) | null = null;
  private savedAt = 0;

  constructor(private readonly deps: RunMonitorDeps) {}

  start(): void {
    if (this.unsubscribe) return;
    const stored = this.deps.settings.get<RunsState | null>(RUNS_KEY, null);
    if (stored) this.tracker.restore(stored, this.deps.clock.now());
    this.unsubscribe = this.deps.control.onCycle(() => this.check());
  }

  stop(): void {
    if (!this.unsubscribe) return;
    this.unsubscribe();
    this.unsubscribe = null;
    // Jeder Phasenwechsel ist schon gespeichert, offen sind nur Energie und letzter Wert eines Laufs
    if (this.tracker.running().size > 0) this.save();
  }

  isRunning(asset: string): boolean {
    return this.tracker.isRunning(asset);
  }

  /** Ein Zyklus: erst speichern, dann senden, damit ein Neustart nichts doppelt meldet */
  private check(): void {
    const now = this.deps.clock.now();
    const before = this.tracker.running();
    const { changes, dirty } = this.tracker.update(this.inputs(), now);
    if (dirty || (before.size > 0 && now - this.savedAt >= SAVE_EVERY_MS)) this.save();
    for (const change of changes) this.report(change);
    this.reportRunning(before, this.tracker.running());
  }

  private reportRunning(before: ReadonlySet<string>, after: ReadonlySet<string>): void {
    for (const id of new Set([...before, ...after]))
      if (before.has(id) !== after.has(id)) this.deps.notifications.runChanged(id);
  }

  private save(): void {
    this.savedAt = this.deps.clock.now();
    this.deps.settings.set(RUNS_KEY, this.tracker.state(this.savedAt));
  }

  private inputs(): RunInput[] {
    const { dryRun, consumers } = this.deps.control.consumers();
    const provides = this.deps.devices.providesMap();
    return consumers.flatMap<RunInput>((consumer) => {
      const source = runSourceOf(provides.get(consumer.device ?? "") ?? []);
      if (source === null || consumer.device === null) return [];
      const { threshold, delay } = this.deps.notifications.runSettings(consumer.id);
      const power = this.numberOf(consumer.device, "meter.power@1", "power");
      const base = { asset: consumer.id, name: consumer.name, power, delayMs: delay * MINUTE_MS };
      if (source === "charger") return [{ ...base, source, ...this.charger(consumer.device) }];
      const on = this.valueOf(consumer.device, "switch@1", "on");
      const active = source === "power" ? above(power, threshold) : asBoolean(on);
      return [{ ...base, source, active, paused: !dryRun && isPaused(consumer, on) }];
    });
  }

  /** `complete` zählt nur freigegeben: Eine gesperrte Wallbox meldet ihn auch mit leerem Auto */
  private charger(device: string): Pick<RunInput, "active" | "paused" | "complete" | "plugged"> {
    const status = this.valueOf(device, "charger@1", "status");
    if (status === undefined || status === "error") return { active: null, paused: false };
    const enabled = this.valueOf(device, "charger@1", "enabled") === true;
    return {
      ...{ active: status === "charging", paused: false },
      ...{ complete: status === "complete" && enabled, plugged: status !== "idle" },
    };
  }

  private numberOf(device: string, capability: string, key: string): number | null {
    const value = this.valueOf(device, capability, key);
    return typeof value === "number" ? value : null;
  }

  /** Wert mit Qualität `good`, sonst `undefined` */
  private valueOf(device: string, capability: string, key: string): unknown {
    const entries = this.deps.devices.datapoints.entries({ device, capability });
    return entries.find((entry) => entry.key === key && entry.quality === "good")?.value;
  }

  private report({ kind, record }: RunChange): void {
    const { asset: consumer, name, start, end } = record;
    const minutes = end === null ? null : Math.round((end - start) / MINUTE_MS);
    const energy = end === null || record.energyWh === null ? null : Math.round(record.energyWh);
    const fields = end === null ? {} : { minutes: minutes ?? 0, energyWh: energy ?? undefined };
    this.deps.logger.info(`consumer run ${kind}`, { asset: consumer, ...fields });
    const data = { consumer, name, start, end, minutes, energy };
    this.deps.bus.emit("core", `consumer.${kind}`, textOf(record), data, [consumer]);
  }
}

/** Im Modus Smart aus, ohne Handschaltung: voltgate wartet auf Überschuss oder den sicheren Zustand */
function isPaused(consumer: ConsumerStatus, on: unknown): boolean {
  return (
    consumer.kind === "switch" &&
    consumer.mode === "smart" &&
    consumer.manual === null &&
    on === false
  );
}

const above = (power: number | null, threshold: number) =>
  power === null ? null : power > threshold;

const asBoolean = (value: unknown) => (typeof value === "boolean" ? value : null);

function textOf({ name, start, end, energyWh }: RunRecord): Reason {
  const consumer = name;
  if (end === null) return { key: "core.event.consumerStarted", params: { consumer } };
  const duration = durationOf(end - start);
  if (energyWh === null)
    return { key: "core.event.consumerFinishedNoEnergy", params: { consumer, duration } };
  const energy = Math.round(energyWh / 100) / 10;
  return { key: "core.event.consumerFinished", params: { consumer, energy, duration } };
}

/** Dauer als `H:MM` */
function durationOf(ms: number): string {
  const minutes = Math.round(ms / MINUTE_MS);
  return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, "0")}`;
}
