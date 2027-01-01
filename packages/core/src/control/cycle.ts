// Schritte des Regelzyklus: readInputs → buildImage → collectDirectives (`strategies.ts`) → allocate
// → applySafety (`safety.ts`) → write. Jeder Schritt liest nur aus dem Prozessabbild; dazu der
// Taktgeber mit Überlappungsschutz.
import type { Clock, TimerHandle } from "@voltgate/sdk";
import { resolveStorageSettings } from "@voltgate/sdk/internal";
import {
  DEFAULT_CHARGER_PHASES,
  NOMINAL_VOLTAGE,
  type AppliedDirective,
  type ControlSettings,
  type CycleHealth,
  type CycleInputs,
  type SiteNode,
} from "@voltgate/sdk/schema";
import type { CoreLogger } from "../logger.js";
import {
  isRestingCharger,
  limitNeedOf,
  type AllocConsumer,
  type AllocInput,
  type BatteryInput,
  type ChargerInput,
  type ConsumerTimers,
} from "./allocator.js";
import {
  consumerLoad,
  headroomsOf,
  isResting,
  limitPath,
  type Headrooms,
  type Load,
} from "./circuits.js";
import type { ConsumerState, DeviceObservation } from "./consumer-state.js";
import type { ControlConsumer } from "./consumers.js";
import { numberOf, readingOf, type ProcessImage, type Reading } from "./process-image.js";
import type { CollectInput } from "./strategies.js";

/** So lange zählt die Leistung eines nicht erreichbaren Verbrauchers noch als letzter Wert */
export const LAST_POWER_MS = 60_000;

/** Vorgaben der Strategien (`StrategyService`) */
export interface DirectiveSource {
  collect(input: CollectInput): Promise<AppliedDirective[]>;
  /** Speicher, die Ziel einer aktiven Strategie sind */
  storageTargets(nodes: readonly SiteNode[]): Set<string>;
}

export interface CycleState {
  nodes: readonly SiteNode[];
  consumers: readonly ControlConsumer[];
  settings: ControlSettings;
  image: ProcessImage;
  /** Verbindungen mit abweichender Kennung (→ ADR-009); ihre Werte sind `error` */
  mismatched?: ReadonlySet<string>;
}

/** Datenpunkt des Zustands: Schalter `on`, Wallbox `enabled` */
export function stateReading(consumer: ControlConsumer, image: ProcessImage): Reading | undefined {
  const id = consumer.node.id;
  return consumer.kind === "charger"
    ? readingOf(image, id, "charger@1", "enabled")
    : readingOf(image, id, "switch@1", "on");
}

/** Zustand am Gerät; Leistung aus `meter.power@1` */
export function observationOf(consumer: ControlConsumer, image: ProcessImage): DeviceObservation {
  const on = stateReading(consumer, image)?.value;
  return {
    on: typeof on === "boolean" ? on : null,
    power: numberOf(image, consumer.node.id, "meter.power@1", "power"),
  };
}

/** Erreichbar: Zustand am Gerät mit Qualität `good` */
export function isReachable(consumer: ControlConsumer, image: ProcessImage): boolean {
  return stateReading(consumer, image)?.quality === "good";
}

/** Gemessene Leistung; ohne guten Wert 60 s lang der letzte, danach `null` */
function powerOf(consumer: ControlConsumer, image: ProcessImage): number | null {
  const reading = readingOf(image, consumer.node.id, "meter.power@1", "power");
  if (typeof reading?.value !== "number") return null;
  const fresh = reading.quality === "good" || image.ts - reading.ts <= LAST_POWER_MS;
  return fresh ? reading.value : null;
}

/**
 * Aktuelle Last eines Verbrauchers [W]; `null`, solange das Gerät nicht selbst „an“ meldet (auch wenn
 * es nur im Schattenbetrieb als an gilt). Ohne Messwert zählt bei Schaltgeräten der Bedarf, bei der
 * Wallbox ihr eingestellter Strom, ohne Auto und mit vollem Auto 0 W.
 */
function loadNow(
  consumer: ControlConsumer,
  state: Pick<ConsumerState, "learnedPower">,
  image: ProcessImage,
): number | null {
  if (stateReading(consumer, image)?.value !== true) return null;
  const measured = powerOf(consumer, image);
  if (measured !== null) return measured;
  if (consumer.kind === "charger") {
    if (isResting(consumer.node, image)) return 0;
    return chargerWatts(chargerInput(image, consumer.node.id));
  }
  return limitNeedOf({ params: consumer.params, learnedPower: state.learnedPower }) ?? 0;
}

const chargerWatts = (charger: ChargerInput) => charger.current * NOMINAL_VOLTAGE * charger.phases;

/** Geregelte Verbraucher mit Zustand und Vorgabe in Prioritätsreihenfolge */
export function allocationConsumers(
  cycle: CycleState,
  states: ReadonlyMap<string, ConsumerState>,
  directives: readonly AppliedDirective[] = [],
): AllocConsumer[] {
  return cycle.consumers
    .map((consumer) => allocConsumer(cycle, consumer, states.get(consumer.node.id)))
    .filter((consumer) => consumer !== null)
    .map((consumer) => withDirective(consumer, directives));
}

/** Vorgabe zum Schalten des Verbrauchers (Speichermodi gehen an die Batterie) */
function withDirective(
  consumer: AllocConsumer,
  directives: readonly AppliedDirective[],
): AllocConsumer {
  const found = directives.find((d) => d.target === consumer.id && d.kind !== "battery-mode");
  if (!found || found.kind === "battery-mode") return consumer;
  const value = typeof found.value === "number" ? found.value : undefined;
  return { ...consumer, directive: { kind: found.kind, value, reason: found.reason } };
}

/** Eingaben des Allocators mit gutem Netzwert */
export function allocationInput(
  cycle: CycleState,
  consumers: readonly AllocConsumer[],
  grid: number,
  headrooms: Headrooms = cycleHeadrooms(cycle, consumers, true),
  withoutCharge?: Headrooms,
): AllocInput {
  const batteries = batteriesOf(cycle);
  const measured = batteries.filter(
    (battery): battery is BatteryInput => !("unmeasured" in battery),
  );
  return {
    ...{ now: cycle.image.ts, grid, reserve: cycle.settings.reserve, consumers },
    batteries: measured,
    batteryUnmeasured: measured.length < batteries.length,
    ...{ headrooms, withoutCharge },
  };
}

/**
 * Spielraum der Grenzen; die Last der geregelten Verbraucher zählt als frei. Eine Wallbox ohne Auto
 * bzw. mit vollem Auto bekommt nichts zugeteilt (`decidedLoad`), ihre gemessene Last bleibt deshalb
 * belegt. Ohne guten Netzwert (`gridGood`, → `GridWatch`) gilt der Netzanschluss als „ohne Messung“,
 * auch wenn sein letzter Wert noch Qualität `good` trägt.
 */
export function cycleHeadrooms(
  cycle: CycleState,
  consumers: readonly AllocConsumer[],
  gridGood: boolean,
): Headrooms {
  const estimates = loadEstimates(consumers);
  const reclaimed = new Map(estimates);
  for (const consumer of consumers.filter((each) => each.charger)) {
    const { id } = consumer;
    const node = cycle.nodes.find((each) => each.id === id);
    if (isRestingCharger(consumer)) reclaimed.delete(id);
    else if (node) reclaimed.set(id, consumerLoad(node, cycle.image, estimates.get(id)));
  }
  const headrooms = headroomsOf(cycle.nodes, cycle.image, reclaimed, estimates);
  const grid = gridNode(cycle)?.id ?? "";
  const room = headrooms.get(grid);
  if (room && !gridGood) headrooms.set(grid, { ...room, unmeasured: true });
  return headrooms;
}

/** Last der laufenden Verbraucher für die Kreise, in denen ihre Messung fehlt */
export function loadEstimates(consumers: readonly AllocConsumer[]): Map<string, Load> {
  const estimates = new Map<string, Load>();
  for (const { id, load, charger } of consumers) {
    if (load === null) continue;
    if (charger) estimates.set(id, { w: chargerWatts(charger), a: charger.current });
    else estimates.set(id, { w: load, a: Math.max(load, 0) / NOMINAL_VOLTAGE });
  }
  return estimates;
}

function allocConsumer(
  cycle: CycleState,
  consumer: ControlConsumer,
  state: ConsumerState | undefined,
): AllocConsumer | null {
  if (consumer.kind === "meter" || !consumer.node.device || !state) return null;
  const { id } = consumer.node;
  const base = {
    ...{ id, mode: consumer.mode, params: consumer.params, on: state.on },
    ...{ learnedPower: state.learnedPower, timers: timersOf(state) },
    load: loadNow(consumer, state, cycle.image),
    reachable: isReachable(consumer, cycle.image),
    ...{ path: limitPath(cycle.nodes, id), manual: consumer.manual !== null },
    ...(consumer.manual?.current !== undefined && { manualCurrent: consumer.manual.current }),
    ...(cycle.mismatched?.has(consumer.node.device) ? { identityMismatch: true } : {}),
  };
  if (consumer.kind === "switch") return { ...base, kind: "switch" };
  return { ...base, kind: "charger", charger: chargerInput(cycle.image, id) };
}

function timersOf(state: ConsumerState): ConsumerTimers {
  const { since, lastOff, pendingOnSince, pendingOffSince } = state;
  const { phasePendingSince, lastPhaseSwitch, phaseBlockedUntil, limitOffAt } = state;
  const { currentRaisedAt, currentLoweredAt } = state;
  return {
    ...{ since, lastOff, pendingOnSince, pendingOffSince, phasePendingSince, lastPhaseSwitch },
    ...{ currentRaisedAt, currentLoweredAt, phaseBlockedUntil, limitOffAt },
  };
}

/** Werte der Wallbox; ohne Angabe 6–16 A und 3 Phasen (`DEFAULT_CHARGER_PHASES`) */
export function chargerInput(image: ProcessImage, id: string): ChargerInput {
  const read = (key: string) => numberOf(image, id, "charger@1", key);
  const status = readingOf(image, id, "charger@1", "status")?.value;
  return {
    status: typeof status === "string" ? status : null,
    current: read("current") ?? 0,
    minCurrent: read("minCurrent") ?? 6,
    maxCurrent: read("maxCurrent") ?? 16,
    phases: numberOf(image, id, "charger.phases@1", "phases") ?? DEFAULT_CHARGER_PHASES,
    switchable: readingOf(image, id, "charger.phases@1", "phases") !== undefined,
  };
}

/** Netzanschluss (Wurzel) des Baums */
export function gridNode(cycle: Pick<CycleState, "nodes">): SiteNode | undefined {
  return cycle.nodes.find((node) => node.type === "grid");
}

export function gridReading(cycle: CycleState): Reading | undefined {
  const grid = gridNode(cycle);
  return grid ? readingOf(cycle.image, grid.id, "meter.power@1", "power") : undefined;
}

function gridPower(cycle: CycleState): number | null {
  const grid = gridNode(cycle);
  return grid ? numberOf(cycle.image, grid.id, "meter.power@1", "power") : null;
}

/** Speicher ohne gültige Messung (weder `good` noch ein Ersatzwert bis `LAST_POWER_MS`) */
export interface UnmeasuredBattery {
  unmeasured: true;
}

function storageNodes(cycle: CycleState): SiteNode[] {
  return cycle.nodes.filter((node) => node.type === "storage");
}

function batteriesOf(cycle: CycleState): (BatteryInput | UnmeasuredBattery)[] {
  return storageNodes(cycle)
    .map((node) => batteryOf(node, cycle.image))
    .filter((battery) => battery !== null);
}

/**
 * Speicher für die Verteilung: Werte mit `good`; sonst bis `LAST_POWER_MS` der letzte Wert, dabei
 * zählt nur Entladung (`max(power, 0)`), danach „ohne Messung“. Ohne `battery@1` am Knoten `null`.
 */
export function batteryOf(
  node: SiteNode,
  image: ProcessImage,
): BatteryInput | UnmeasuredBattery | null {
  if (node.capability !== "battery@1") return null;
  const power = batteryValue(image, node.id, "power");
  const soc = batteryValue(image, node.id, "soc");
  if (power === null || soc === null) return { unmeasured: true };
  const value = power.good ? power.value : Math.max(power.value, 0);
  return { power: value, soc: soc.value, priorityUntilSoc: priorityOf(node) };
}

/** Wert mit `good` oder Ersatzwert bis `LAST_POWER_MS`; sonst `null` */
function batteryValue(
  image: ProcessImage,
  id: string,
  key: string,
): { value: number; good: boolean } | null {
  const reading = readingOf(image, id, "battery@1", key);
  if (typeof reading?.value !== "number") return null;
  if (reading.quality === "good") return { value: reading.value, good: true };
  return image.ts - reading.ts <= LAST_POWER_MS ? { value: reading.value, good: false } : null;
}

/** Speicher für die Anzeige: Werte unabhängig von der Qualität */
function displayBattery(node: SiteNode, image: ProcessImage): BatteryInput | null {
  const power = numberOf(image, node.id, "battery@1", "power");
  const soc = numberOf(image, node.id, "battery@1", "soc");
  if (power === null || soc === null) return null;
  return { power, soc, priorityUntilSoc: priorityOf(node) };
}

const priorityOf = (node: SiteNode) => resolveStorageSettings(node.settings).priorityUntilSoc;

/** Eingangswerte für Log und WS: Netz, PV, Batterie (Summe), Reserve, verfügbarer Überschuss */
export function cycleInputs(cycle: CycleState, available: number | null): CycleInputs {
  const producers = cycle.nodes.filter((node) => node.type === "producer");
  const pv = producers.map((node) => numberOf(cycle.image, node.id, "meter.power@1", "power"));
  const batteries = storageNodes(cycle)
    .map((node) => displayBattery(node, cycle.image))
    .filter((each) => each !== null);
  const battery = batteries[0]
    ? { ...batteries[0], power: batteries.reduce((sum, b) => sum + b.power, 0) }
    : null;
  const pvSum = pv.some((value) => value !== null)
    ? pv.reduce<number>((s, v) => s + (v ?? 0), 0)
    : null;
  return { grid: gridPower(cycle), pv: pvSum, battery, reserve: cycle.settings.reserve, available };
}

/** Taktgeber: misst die Dauer, überspringt überlappende Zyklen mit Warnung */
export class CycleTimer {
  private timer: TimerHandle | null = null;
  private running = false;
  private readonly stats: CycleHealth = { lastAt: null, durationMs: null, skipped: 0, count: 0 };

  constructor(
    private readonly clock: Clock,
    private readonly logger: CoreLogger,
    private readonly run: () => Promise<void>,
  ) {}

  start(intervalMs: number): void {
    this.stop();
    this.timer = this.clock.setInterval(() => void this.tick(), intervalMs);
  }

  stop(): void {
    this.timer?.cancel();
    this.timer = null;
  }

  health(): CycleHealth {
    return { ...this.stats };
  }

  /** Fehlergrenze des Zyklus: Fehler werden geloggt, der nächste Zyklus läuft normal */
  async tick(): Promise<void> {
    if (this.running) {
      this.stats.skipped++;
      this.logger.warn("control cycle skipped", { reason: "overlap", skipped: this.stats.skipped });
      return;
    }
    this.running = true;
    const started = this.clock.now();
    try {
      await this.run();
    } catch (err) {
      this.logger.error("control cycle failed", {
        error: err instanceof Error ? err.message : String(err),
      });
    } finally {
      this.finish(started);
    }
  }

  private finish(started: number): void {
    this.running = false;
    this.stats.count++;
    this.stats.lastAt = started;
    this.stats.durationMs = Math.round((this.clock.now() - started) / this.clock.timeScale);
  }
}
