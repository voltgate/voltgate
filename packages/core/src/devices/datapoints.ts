// Datenpunkte der Geräte: Validierung gegen die Capability, Qualität und Alterung (Takt 1 s)
import type { Clock, TimerHandle } from "@voltgate/sdk";
import { type Listeners, publishErrors } from "@voltgate/sdk/internal";
import type { CapabilityDef, DatapointEntry, Quality, Unit } from "@voltgate/sdk/schema";
import { listenersOf } from "../listeners.js";
import type { CoreLogger } from "../logger.js";
import type { CapabilityRegistry } from "./capability-registry.js";

export const DATAPOINTS_TOPIC = "datapoints";
export const AGING_TICK_MS = 1000;

interface Point {
  value: unknown;
  unit?: Unit;
  ts: number;
  quality: Quality;
}

export interface TrackedDevice {
  id: string;
  addon: string;
  provides: string[];
  staleAfterMs: number;
}

interface Tracked extends TrackedDevice {
  points: Map<string, Map<string, Point>>;
  status: { state: "ok" | "error"; message: string | null };
  offline: boolean;
  /** Zuletzt ungültig gemeldete Werte (`<capability>\u0000<key>`), für das Log beim Wechsel */
  invalid: Set<string>;
}

export interface PublishInput {
  device: string;
  capability: string;
  values: Record<string, unknown>;
  ts: number;
}

export interface StatusInput {
  device: string;
  state: "ok" | "error";
  message: string | null;
}

/** Gültige Werte einer Meldung (für Befehle und Handschaltung) */
export type ValuesListener = (input: PublishInput) => void;

export interface DatapointFilter {
  device?: string;
  capability?: string;
}

export interface DatapointOptions {
  clock: Clock;
  logger: CoreLogger;
  registry: CapabilityRegistry;
  /** Geänderte Werte oder Qualitäten (für das WS-Thema `datapoints`) */
  onChange: (entries: DatapointEntry[]) => void;
}

export class DatapointStore {
  private readonly devices = new Map<string, Tracked>();
  private readonly listeners: Listeners<PublishInput>;
  /** Gesperrte Geräte (andere Kennung): alle Werte gelten als `error`, auch nach `track` */
  private readonly blocked = new Set<string>();
  private timer: TimerHandle | null = null;

  constructor(private readonly opts: DatapointOptions) {
    this.listeners = listenersOf(opts.logger, "datapoint");
  }

  start(): void {
    this.timer ??= this.opts.clock.setInterval(() => this.tick(), AGING_TICK_MS);
  }

  stop(): void {
    this.timer?.cancel();
    this.timer = null;
  }

  /** Meldet ein Gerät an (auch nach einer Änderung); Werte entfallen nur für weggefallene Capabilities */
  track(device: TrackedDevice, offline: boolean): void {
    const previous = this.devices.get(device.id);
    const points = previous?.points ?? new Map<string, Map<string, Point>>();
    for (const capability of points.keys())
      if (!device.provides.includes(capability)) points.delete(capability);
    const status = previous?.status ?? { state: "ok" as const, message: null };
    const invalid = previous?.invalid ?? new Set<string>();
    this.devices.set(device.id, { ...device, points, status, offline, invalid });
    this.refresh([device.id]);
  }

  untrack(id: string): void {
    this.devices.delete(id);
  }

  /** Sperre wegen einer abweichenden Kennung setzen bzw. aufheben; Qualitäten neu bewerten */
  setBlocked(id: string, blocked: boolean): void {
    if (blocked === this.blocked.has(id)) return;
    if (blocked) this.blocked.add(id);
    else this.blocked.delete(id);
    this.refresh([id]);
  }

  onValues(listener: ValuesListener): () => void {
    return this.listeners.add(listener);
  }

  /** Meldung eines Workers; ungültige Werte werden verworfen und beim Wechsel geloggt */
  publish(addon: string, input: PublishInput): void {
    const capability = this.accept(addon, input);
    const tracked = this.devices.get(input.device);
    if (!capability || !tracked) return;
    const valid = this.validValues(tracked, capability, input);
    const ts = Math.min(input.ts, this.opts.clock.now());
    if (Object.keys(valid).length === 0) return;
    const changed = this.store(tracked, capability, valid, ts);
    if (changed.length > 0) this.opts.onChange(changed);
    this.listeners.notify({ ...input, values: valid, ts });
  }

  setStatus(addon: string, input: StatusInput): void {
    const tracked = this.devices.get(input.device);
    if (tracked?.addon !== addon) return;
    const { state, message } = tracked.status;
    if (state === input.state && message === input.message) return;
    tracked.status = { state: input.state, message: input.message };
    const level = input.state === "error" ? "warn" : "info";
    this.opts.logger[level](`device ${input.state}`, {
      device: input.device,
      message: input.message ?? "",
    });
    this.refresh([input.device]);
  }

  /** Läuft das Addon nicht, gelten alle Datenpunkte seiner Geräte als `error` */
  setOffline(addon: string, offline: boolean): void {
    const ids = [...this.devices.values()].filter((d) => d.addon === addon).map((d) => d.id);
    ids.forEach((id) => this.mark(id, offline));
    this.refresh(ids);
  }

  entries(filter: DatapointFilter = {}): DatapointEntry[] {
    return [...this.devices.values()]
      .filter((device) => filter.device === undefined || device.id === filter.device)
      .flatMap((device) => entriesOf(device, filter.capability));
  }

  values(device: string, capability: string): Record<string, unknown> {
    const points = this.devices.get(device)?.points.get(capability);
    return Object.fromEntries([...(points ?? [])].map(([key, point]) => [key, point.value]));
  }

  statusOf(device: string): Tracked["status"] | undefined {
    return this.devices.get(device)?.status;
  }

  /** Alterung: neu veraltete Werte loggen, Änderungen melden */
  tick(): void {
    this.refresh([...this.devices.keys()]);
  }

  private mark(id: string, offline: boolean): void {
    const tracked = this.devices.get(id);
    if (tracked) tracked.offline = offline;
  }

  private accept(addon: string, input: PublishInput): CapabilityDef | undefined {
    const tracked = this.devices.get(input.device);
    const fields = { addon, device: input.device, capability: input.capability };
    if (tracked?.addon !== addon) {
      this.opts.logger.warn("datapoints of unknown device", fields);
      return undefined;
    }
    const capability = this.opts.registry.find(input.capability);
    if (!capability || !tracked.provides.includes(input.capability)) {
      this.opts.logger.warn("datapoints of capability not provided", fields);
      return undefined;
    }
    return capability;
  }

  private validValues(
    tracked: Tracked,
    capability: CapabilityDef,
    input: PublishInput,
  ): Record<string, unknown> {
    const errors = publishErrors(capability, input.values);
    const keys = new Set([...Object.keys(input.values), ...Object.keys(errors)]);
    for (const key of keys) this.logValidity(tracked, capability.id, key, errors[key]);
    return Object.fromEntries(Object.entries(input.values).filter(([key]) => !errors[key]));
  }

  /** `datapoint invalid` beim ersten ungültigen Wert, `datapoint valid again` beim nächsten gültigen */
  private logValidity(tracked: Tracked, capability: string, key: string, error?: string): void {
    const id = `${capability}\u0000${key}`;
    const fields = { device: tracked.id, capability, key };
    if (error === undefined) {
      if (tracked.invalid.delete(id)) this.opts.logger.info("datapoint valid again", fields);
    } else if (!tracked.invalid.has(id)) {
      tracked.invalid.add(id);
      this.opts.logger.warn("datapoint invalid", { ...fields, error });
    }
  }

  private store(
    tracked: Tracked,
    capability: CapabilityDef,
    values: Record<string, unknown>,
    ts: number,
  ): DatapointEntry[] {
    const points = tracked.points.get(capability.id) ?? new Map<string, Point>();
    tracked.points.set(capability.id, points);
    const changed: DatapointEntry[] = [];
    for (const [key, value] of Object.entries(values)) {
      const unit = capability.datapoints.find((def) => def.key === key)?.unit;
      const point: Point = { value, unit, ts, quality: this.qualityOf(tracked, ts) };
      const before = points.get(key);
      // Eine verspätete ältere Meldung überschreibt keinen neueren Wert
      if (before && before.ts > ts) continue;
      points.set(key, point);
      if (!before || differs(before, point))
        changed.push(toEntry(tracked.id, capability.id, key, point));
    }
    return changed;
  }

  /** Qualität neu berechnen; Wechsel melden, `stale` einmal pro Capability loggen */
  private refresh(ids: string[]): void {
    const changed: DatapointEntry[] = [];
    for (const id of ids) {
      const tracked = this.devices.get(id);
      if (tracked) changed.push(...this.requalify(tracked));
    }
    if (changed.length > 0) this.opts.onChange(changed);
  }

  private requalify(tracked: Tracked): DatapointEntry[] {
    const changed: DatapointEntry[] = [];
    for (const [capability, points] of tracked.points) {
      let staleSince: number | null = null;
      for (const [key, point] of points) {
        const quality = this.qualityOf(tracked, point.ts);
        if (quality === point.quality) continue;
        if (quality === "stale") staleSince = Math.max(staleSince ?? 0, point.ts);
        point.quality = quality;
        changed.push(toEntry(tracked.id, capability, key, point));
      }
      if (staleSince !== null) this.logStale(tracked.id, capability, staleSince);
    }
    return changed;
  }

  private logStale(device: string, capability: string, ts: number): void {
    const age = `${Math.round((this.opts.clock.now() - ts) / 1000)}s`;
    this.opts.logger.warn("datapoint stale", { device, capability, age });
  }

  private qualityOf(tracked: Tracked, ts: number): Quality {
    if (tracked.offline || tracked.status.state === "error" || this.blocked.has(tracked.id))
      return "error";
    return this.opts.clock.now() - ts > tracked.staleAfterMs ? "stale" : "good";
  }
}

function entriesOf(device: Tracked, capability?: string): DatapointEntry[] {
  return [...device.points]
    .filter(([id]) => capability === undefined || id === capability)
    .flatMap(([id, points]) =>
      [...points].map(([key, point]) => toEntry(device.id, id, key, point)),
    );
}

function toEntry(device: string, capability: string, key: string, point: Point): DatapointEntry {
  const { value, unit, ts, quality } = point;
  return { device, capability, key, value, ...(unit ? { unit } : {}), ts, quality };
}

function differs(before: Point, after: Point): boolean {
  return (
    before.quality !== after.quality || JSON.stringify(before.value) !== JSON.stringify(after.value)
  );
}

/** Teil eines Ereignisses für den Filter eines Abonnenten */
export function narrowDatapoints(payload: unknown, filter: DatapointFilter): unknown {
  const { datapoints } = payload as { datapoints: DatapointEntry[] };
  const matching = datapoints.filter(
    (entry) =>
      (filter.device === undefined || entry.device === filter.device) &&
      (filter.capability === undefined || entry.capability === filter.capability),
  );
  return matching.length > 0 ? { datapoints: matching } : undefined;
}
