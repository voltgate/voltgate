// Verteilung des PV-Überschusses nach Entscheidung 19 (Plan): reine Funktion ohne Uhr und I/O.
// available = −grid − batteryTerm + Σ(Leistung eingeschalteter Smart-Verbraucher) − reserve.
// Dazu die Grenzen der Stromkreise auf dem Pfad (`circuits.ts`) und die Phasen der Wallbox.
import {
  NOMINAL_VOLTAGE,
  type ConsumerMode,
  type Decision,
  type ManualPolicy,
  type PhaseSwitch,
  type Reason,
  type SafeState,
} from "@voltgate/sdk/schema";
import { capOf, NO_CAP, occupy, type Cap, type Headrooms, type Load } from "./circuits.js";
import { choosePhases, type PhaseTimers } from "./phases.js";

export interface ConsumerParams {
  nominalPower: number | null;
  /** Anteil 1…100 % */
  sunShare: number;
  gridTolerance: number;
  /** Sekunden */
  onDelay: number;
  offDelay: number;
  minRuntime: number;
  minOffTime: number;
  minPower: number | null;
  maxPower: number | null;
  safeState: SafeState;
  onManual: ManualPolicy;
  /** `HH:MM` */
  expireAt: string;
  phaseSwitch: PhaseSwitch;
  /** Sekunden */
  phaseSwitchDelay: number;
}

export interface ChargerInput {
  status: string | null;
  current: number;
  minCurrent: number;
  maxCurrent: number;
  phases: number;
  /** Phasen umschaltbar (`charger.phases@1`) */
  switchable: boolean;
}

/** Zeiten eines Verbrauchers [ms]; `pending*` setzt der Allocator */
export interface ConsumerTimers extends PhaseTimers {
  since: number | null;
  lastOff: number | null;
  pendingOnSince: number | null;
  pendingOffSince: number | null;
}

/** Vorgabe einer Strategie für einen Verbraucher (nur im Modus Smart wirksam) */
export interface ConsumerDirective {
  kind: "force-on" | "force-off" | "min-power";
  /** Mindestleistung [W] bei `min-power` */
  value?: number;
  reason: Reason;
}

export interface AllocConsumer {
  id: string;
  kind: "switch" | "charger";
  mode: ConsumerMode;
  params: ConsumerParams;
  /** Zustand (Gerät bzw. im dry-run der zuletzt entschiedene) */
  on: boolean;
  /** Gemessene Leistung [W], 0 wenn unbekannt */
  power: number;
  /** Zustand am Gerät aktuell; sonst keine Befehle */
  reachable: boolean;
  /** Der Modus stammt aus einer Handschaltung am Gerät */
  manual?: boolean;
  /** Knoten mit Grenze auf dem Pfad zur Wurzel */
  path: readonly string[];
  learnedPower: number | null;
  charger?: ChargerInput;
  timers: ConsumerTimers;
  directive?: ConsumerDirective;
}

export interface BatteryInput {
  power: number;
  soc: number;
  priorityUntilSoc: number;
}

export interface AllocInput {
  now: number;
  grid: number;
  batteries: readonly BatteryInput[];
  reserve: number;
  /** In Prioritätsreihenfolge */
  consumers: readonly AllocConsumer[];
  /** Spielraum der Grenzen (wird nicht verändert) */
  headrooms: Headrooms;
}

/** Modus `on` über einer Grenze: zurückgeregelt, mit Warnung */
export interface LimitViolation {
  consumer: string;
  node: string;
}

export interface AllocResult {
  available: number;
  decisions: Decision[];
  timers: Map<string, ConsumerTimers>;
  violations: LimitViolation[];
  /** Knoten, deren Grenze in diesem Zyklus gekürzt oder ein Einschalten verhindert hat */
  limiting: string[];
}

/** Ergebnis für einen Verbraucher: Entscheidung, belegte Leistung, neue Zeiten */
interface Step {
  decision: Decision;
  occupied: number;
  timers: ConsumerTimers;
  /** Knoten, dessen Grenze ein Verbraucher im Modus `on` verletzt hätte */
  violation?: string;
}

interface Context {
  now: number;
  available: number;
  /** Ladeleistung der Batterie, die wegen ihres Vorrangs nicht zählt */
  withheld: number;
  batteries: readonly BatteryInput[];
  /** Kleinster Spielraum der Grenzen auf dem Pfad des Verbrauchers */
  cap: Cap;
  /** Namen der Knoten mit Grenze (für Begründungen) */
  names: ReadonlyMap<string, string>;
}

export function allocate(input: AllocInput): AllocResult {
  const headrooms: Headrooms = new Map(input.headrooms);
  const names = new Map([...headrooms].map(([id, room]) => [id, room.name]));
  const base = { now: input.now, withheld: withheldCharge(input.batteries), names };
  let available = baseAvailable(input) + reclaimed(input.consumers);
  const start = available;
  const result: AllocResult = {
    ...{ available: 0, decisions: [], timers: new Map(), violations: [], limiting: [] },
  };
  for (const consumer of input.consumers) {
    const cap = capOf(consumer.path, headrooms);
    const step = decide(consumer, { ...base, available, cap, batteries: input.batteries });
    available -= step.occupied;
    occupy(consumer.path, headrooms, decidedLoad(consumer, step.decision));
    collect(result, consumer, step, cap);
  }
  return { ...result, available: Math.round(start) };
}

function collect(result: AllocResult, consumer: AllocConsumer, step: Step, cap: Cap): void {
  result.decisions.push(step.decision);
  result.timers.set(consumer.id, step.timers);
  if (step.violation) result.violations.push({ consumer: consumer.id, node: step.violation });
  const node = limitingNode(consumer, step.decision, cap);
  if (node !== null && !result.limiting.includes(node)) result.limiting.push(node);
}

/**
 * Knoten, dessen Grenze die Entscheidung bestimmt hat: Begründung „Grenze“ (Aus statt An bzw.
 * verhindertes Einschalten) oder eine Wallbox, deren Strom der Spielraum unter ihr Maximum drückt
 */
function limitingNode(consumer: AllocConsumer, decision: Decision, cap: Cap): string | null {
  if (cap.node === null) return null;
  if (decision.reason.key === reason("circuitLimit").key) return cap.node;
  const { charger } = consumer;
  if (!charger || decision.action !== "on" || decision.value === undefined) return null;
  const phased = {
    ...consumer,
    charger: { ...charger, phases: decision.phases ?? charger.phases },
  };
  const capped = chargerCap(phased, cap);
  return capped < maxCurrentOf(phased) && decision.value >= capped ? cap.node : null;
}

/** Last nach der Entscheidung: Wallbox mit ihrem Strom, Schaltgerät mit Leistung bzw. Bedarf */
function decidedLoad(consumer: AllocConsumer, decision: Decision): Load {
  if (decision.action === "off") return { w: 0, a: 0 };
  const { charger } = consumer;
  if (charger) {
    const a = decision.value ?? charger.current;
    return { w: a * NOMINAL_VOLTAGE * (decision.phases ?? charger.phases), a };
  }
  const w = consumer.power > 0 ? consumer.power : (needOf(consumer) ?? 0);
  return { w, a: w / NOMINAL_VOLTAGE };
}

/** −grid − batteryTerm − reserve */
export function baseAvailable(input: Pick<AllocInput, "grid" | "batteries" | "reserve">): number {
  const battery = input.batteries.reduce((sum, b) => sum + batteryTerm(b), 0);
  return -input.grid - battery - input.reserve;
}

/** Ab `priorityUntilSoc` zählt Ladeleistung als Überschuss, darunter gehört sie der Batterie */
export function batteryTerm(battery: BatteryInput): number {
  return battery.soc >= battery.priorityUntilSoc ? battery.power : Math.max(battery.power, 0);
}

function withheldCharge(batteries: readonly BatteryInput[]): number {
  return batteries.reduce((sum, b) => sum + (batteryTerm(b) - b.power), 0);
}

/** Leistung der Smart-Verbraucher, die gerade laufen (sie stehen zur Verteilung) */
function reclaimed(consumers: readonly AllocConsumer[]): number {
  return consumers
    .filter((consumer) => consumer.mode === "smart" && consumer.on)
    .reduce((sum, consumer) => sum + consumer.power, 0);
}

function decide(consumer: AllocConsumer, ctx: Context): Step {
  if (!consumer.reachable) return unreachable(consumer);
  if (consumer.mode !== "smart") return forced(consumer, ctx);
  if (consumer.charger && !hasVehicle(consumer.charger)) return noVehicle(consumer);
  if (consumer.directive) return directed(consumer, consumer.directive, ctx);
  return consumer.charger ? phased(consumer, consumer.charger, ctx) : smart(consumer, ctx);
}

/**
 * Vorgabe einer Strategie im Modus Smart: wie Modus `on` bzw. `off`, aber unter den Grenzen der
 * Stromkreise und mit der Begründung der Vorgabe. Die Leistung bleibt belegt.
 */
function directed(consumer: AllocConsumer, directive: ConsumerDirective, ctx: Context): Step {
  if (directive.kind === "force-off") return idle(consumer, "off", directive.reason);
  const over = forcedOverLimit(consumer, ctx);
  if (over) return idle(consumer, "off", limitText(over, ctx));
  const { charger } = consumer;
  const timers = clearedTimers(consumer);
  if (!charger) {
    const occupied = consumer.power > 0 ? consumer.power : (needOf(consumer) ?? 0);
    return {
      decision: decisionOf(consumer, true, directive.reason, !consumer.on),
      occupied,
      timers,
    };
  }
  const current = directedCurrent(consumer, directive, ctx);
  const changed = !consumer.on || current !== charger.current;
  const decision = decisionOf(consumer, true, directive.reason, changed, current);
  return { decision, occupied: chargerPower(current, charger), timers };
}

/** `force-on`: höchster Strom; `min-power`: mindestens die Vorgabe, bei Überschuss mehr */
function directedCurrent(
  consumer: AllocConsumer,
  directive: ConsumerDirective,
  ctx: Context,
): number {
  if (directive.kind === "force-on") return forcedCurrent(consumer, ctx.cap);
  const phases = consumer.charger?.phases ?? 3;
  const minimum = Math.ceil((directive.value ?? 0) / (NOMINAL_VOLTAGE * phases));
  const upper = Math.min(maxCurrentOf(consumer), chargerCap(consumer, ctx.cap));
  return Math.min(Math.max(chargerCurrent(consumer, ctx.available, ctx.cap), minimum), upper);
}

/** Smart: Bedarf prüfen (auch gegen die Grenzen), dann ein- bzw. ausschalten */
function smart(consumer: AllocConsumer, ctx: Context): Step {
  const need = needOf(consumer);
  if (need === null) return idle(consumer, "off", reason("noPower"));
  const limit = limitReason(consumer, need, ctx);
  if (limit) return idle(consumer, "off", limit);
  return consumer.on ? running(consumer, need, ctx) : waiting(consumer, need, ctx);
}

/** Wallbox: erst die Phasen wählen, dann wie jeder Smart-Verbraucher */
function phased(consumer: AllocConsumer, charger: ChargerInput, ctx: Context): Step {
  const input = {
    ...{ setting: consumer.params.phaseSwitch, delay: consumer.params.phaseSwitchDelay },
    ...{ switchable: charger.switchable, phases: charger.phases, minCurrent: charger.minCurrent },
  };
  const choice = choosePhases(input, ctx.available, ctx.now, consumer.timers);
  const adjusted = {
    ...consumer,
    charger: { ...charger, phases: choice.phases },
    timers: { ...consumer.timers, ...choice.timers },
  };
  const step = smart(adjusted, ctx);
  if (choice.phases === charger.phases) return step;
  const why = reason("phaseSwitch", { phases: choice.phases });
  return {
    ...step,
    decision: { ...step.decision, phases: choice.phases, changed: true, reason: why },
  };
}

/** Zustand am Gerät unbekannt: keine Befehle; seine Leistung bleibt belegt */
function unreachable(consumer: AllocConsumer): Step {
  const decision = decisionOf(consumer, consumer.on, reason("unreachable"), false);
  const occupied = consumer.mode === "smart" && consumer.on ? consumer.power : 0;
  return { decision, occupied, timers: clearedTimers(consumer) };
}

/** Modus `on`/`off` umgeht die Verteilung; die Leistung steckt bereits im Netzwert */
function forced(consumer: AllocConsumer, ctx: Context): Step {
  const on = consumer.mode === "on";
  if (on) {
    const over = forcedOverLimit(consumer, ctx);
    if (over) return { ...idle(consumer, "off", limitText(over, ctx)), violation: over };
  }
  const value = on && consumer.charger ? forcedCurrent(consumer, ctx.cap) : undefined;
  const changed =
    consumer.on !== on || (value !== undefined && value !== consumer.charger?.current);
  const decision = decisionOf(consumer, on, modeReason(consumer), changed, value);
  return { decision, occupied: 0, timers: clearedTimers(consumer) };
}

/** Begründung für Modus `on`/`off`: gesetzt oder per Handschaltung */
export function modeReason(consumer: AllocConsumer): Reason {
  if (consumer.manual) return reason("manual");
  return reason(consumer.mode === "on" ? "modeOn" : "modeOff");
}

/** Modus `on` über der Grenze: Knoten der Grenze, sonst `null` */
function forcedOverLimit(consumer: AllocConsumer, ctx: Context): string | null {
  const need = consumer.charger ? needOf(consumer) : consumer.power || needOf(consumer);
  return need === null ? null : fitsNot(consumer, need, ctx.cap);
}

/** Wallbox im Modus `on`: `maxCurrent`, höchstens bis zur Grenze */
function forcedCurrent(consumer: AllocConsumer, cap: Cap): number {
  return Math.min(maxCurrentOf(consumer), chargerCap(consumer, cap));
}

/** Passt der Bedarf nicht unter die Grenzen auf dem Pfad: Begründung, sonst `null` */
function limitReason(consumer: AllocConsumer, need: number, ctx: Context): Reason | null {
  const node = fitsNot(consumer, need, ctx.cap);
  return node === null ? null : limitText(node, ctx);
}

/** Knoten der verletzten Grenze oder `null` */
function fitsNot(consumer: AllocConsumer, need: number, cap: Cap): string | null {
  const { charger } = consumer;
  const fits = charger
    ? charger.minCurrent <= chargerCap(consumer, cap)
    : need <= cap.w && need / NOMINAL_VOLTAGE <= cap.a;
  return fits ? null : cap.node;
}

function limitText(node: string, ctx: Context): Reason {
  return reason("circuitLimit", { circuit: ctx.names.get(node) ?? node });
}

/** Höchster Strom der Wallbox unter den Grenzen (pro Phase) */
function chargerCap(consumer: AllocConsumer, cap: Cap): number {
  const phases = consumer.charger?.phases ?? 3;
  return Math.floor(Math.min(cap.a, cap.w / (NOMINAL_VOLTAGE * phases)));
}

function noVehicle(consumer: AllocConsumer): Step {
  const key = consumer.charger?.status === "complete" ? "complete" : "noVehicle";
  return idle(consumer, consumer.on ? "on" : "off", reason(key));
}

/** Kein Zugriff auf den Überschuss; der Zustand bleibt */
function idle(consumer: AllocConsumer, action: "on" | "off", why: Reason): Step {
  const decision = decisionOf(consumer, action === "on", why, consumer.on !== (action === "on"));
  return { decision, occupied: 0, timers: clearedTimers(consumer) };
}

/** Mindestleistung: Nennleistung bzw. `minCurrent × 230 V × Phasen` */
export function needOf(consumer: AllocConsumer): number | null {
  const { charger, params } = consumer;
  if (charger) return Math.max(chargerPower(charger.minCurrent, charger), params.minPower ?? 0);
  return params.nominalPower ?? consumer.learnedPower;
}

/** Aus: einschalten, wenn `available ≥ need × sunShare` für `onDelay` gilt */
function waiting(consumer: AllocConsumer, need: number, ctx: Context): Step {
  const threshold = (need * consumer.params.sunShare) / 100;
  const timers = { ...consumer.timers, pendingOffSince: null };
  if (ctx.available < threshold) {
    const why = shortfallReason(ctx, threshold);
    return {
      decision: decisionOf(consumer, false, why, false),
      occupied: 0,
      timers: { ...timers, pendingOnSince: null },
    };
  }
  const offFor = sinceSeconds(consumer.timers.lastOff, ctx.now);
  if (offFor !== null && offFor < consumer.params.minOffTime) {
    const why = reason("minOffTime", { seconds: Math.ceil(consumer.params.minOffTime - offFor) });
    return { decision: decisionOf(consumer, false, why, false), occupied: 0, timers };
  }
  return pendingOn(consumer, need, ctx, timers);
}

function pendingOn(
  consumer: AllocConsumer,
  need: number,
  ctx: Context,
  timers: ConsumerTimers,
): Step {
  const pendingOnSince = timers.pendingOnSince ?? ctx.now;
  const waited = (ctx.now - pendingOnSince) / 1000;
  const next = { ...timers, pendingOnSince };
  if (waited < consumer.params.onDelay) {
    const why = reason("onDelay", { seconds: Math.ceil(consumer.params.onDelay - waited) });
    return { decision: decisionOf(consumer, false, why, false), occupied: need, timers: next };
  }
  return switchedOn(consumer, need, ctx, { ...next, pendingOnSince: null });
}

function switchedOn(
  consumer: AllocConsumer,
  need: number,
  ctx: Context,
  timers: ConsumerTimers,
): Step {
  const why = surplusReason(consumer, need, ctx.available);
  if (!consumer.charger)
    return { decision: decisionOf(consumer, true, why, true), occupied: need, timers };
  const current = chargerCurrent(consumer, ctx.available, ctx.cap);
  const decision = decisionOf(consumer, true, why, true, current);
  return { decision, occupied: chargerPower(current, consumer.charger), timers };
}

/** An: ausschalten, wenn `available − need × sunShare < −gridTolerance` für `offDelay` gilt */
function running(consumer: AllocConsumer, need: number, ctx: Context): Step {
  const threshold = (need * consumer.params.sunShare) / 100;
  const timers = { ...consumer.timers, pendingOnSince: null };
  if (ctx.available - threshold >= -consumer.params.gridTolerance) {
    return keepRunning(consumer, need, ctx, { ...timers, pendingOffSince: null });
  }
  return pendingOff(consumer, need, ctx, {
    ...timers,
    pendingOffSince: timers.pendingOffSince ?? ctx.now,
  });
}

/** Zu wenig Überschuss: erst Mindestlaufzeit, dann `offDelay` abwarten */
function pendingOff(
  consumer: AllocConsumer,
  need: number,
  ctx: Context,
  timers: ConsumerTimers,
): Step {
  const hold = holdReason(consumer, ctx.now, timers);
  if (hold) return stayOn(consumer, need, ctx, hold, timers);
  const why = shortfallReason(ctx, (need * consumer.params.sunShare) / 100);
  const decision = decisionOf(consumer, false, why, true);
  return { decision, occupied: 0, timers: { ...timers, pendingOffSince: null } };
}

/** Grund, (noch) nicht auszuschalten, oder `null` */
function holdReason(consumer: AllocConsumer, now: number, timers: ConsumerTimers): Reason | null {
  const { minRuntime, offDelay } = consumer.params;
  const runFor = sinceSeconds(consumer.timers.since, now);
  if (runFor !== null && runFor < minRuntime) {
    return reason("minRuntime", { seconds: Math.ceil(minRuntime - runFor) });
  }
  const waited = sinceSeconds(timers.pendingOffSince, now) ?? 0;
  return waited < offDelay ? reason("offDelay", { seconds: Math.ceil(offDelay - waited) }) : null;
}

function keepRunning(
  consumer: AllocConsumer,
  need: number,
  ctx: Context,
  timers: ConsumerTimers,
): Step {
  return stayOn(consumer, need, ctx, surplusReason(consumer, need, ctx.available), timers);
}

/** Bleibt an; die Wallbox folgt dem Überschuss mit ihrem Strom */
function stayOn(
  consumer: AllocConsumer,
  need: number,
  ctx: Context,
  why: Reason,
  timers: ConsumerTimers,
): Step {
  const { charger } = consumer;
  if (!charger) {
    const occupied = consumer.power > 0 ? consumer.power : need;
    return { decision: decisionOf(consumer, true, why, false), occupied, timers };
  }
  const current = chargerCurrent(consumer, ctx.available, ctx.cap);
  const decision = decisionOf(consumer, true, why, current !== charger.current, current);
  return { decision, occupied: chargerPower(current, charger), timers };
}

/**
 * `clamp(available / (230 V × Phasen), minCurrent, maxCurrent)` in ganzen Ampere, dazu höchstens
 * der Spielraum der Grenzen
 */
export function chargerCurrent(consumer: AllocConsumer, available: number, cap = NO_CAP): number {
  const charger = consumer.charger;
  if (!charger) return 0;
  const wanted = Math.floor(available / (NOMINAL_VOLTAGE * charger.phases));
  const upper = Math.min(maxCurrentOf(consumer), chargerCap(consumer, cap));
  return Math.min(Math.max(wanted, charger.minCurrent), upper);
}

/** `maxCurrent` der Wallbox, begrenzt durch `maxPower` */
function maxCurrentOf(consumer: AllocConsumer): number {
  const charger = consumer.charger;
  if (!charger) return 0;
  const { maxPower } = consumer.params;
  const byPower =
    maxPower === null ? Infinity : Math.floor(maxPower / (NOMINAL_VOLTAGE * charger.phases));
  return Math.max(charger.minCurrent, Math.min(charger.maxCurrent, byPower));
}

function chargerPower(current: number, charger: ChargerInput): number {
  return current * NOMINAL_VOLTAGE * charger.phases;
}

function hasVehicle(charger: ChargerInput): boolean {
  return charger.status !== "idle" && charger.status !== "complete";
}

function surplusReason(consumer: AllocConsumer, need: number, available: number): Reason {
  return reason("surplus", {
    available: Math.round(available),
    need: Math.round(need),
    sunShare: consumer.params.sunShare,
  });
}

/** Zu wenig Überschuss; reicht er nur ohne den Vorrang der Batterie, steht das als Grund da */
function shortfallReason(ctx: Context, threshold: number): Reason {
  if (ctx.withheld > 0 && ctx.available + ctx.withheld >= threshold) {
    const battery = ctx.batteries.find((b) => b.soc < b.priorityUntilSoc);
    return reason("batteryPriority", {
      soc: Math.round(battery?.soc ?? 0),
      limit: battery?.priorityUntilSoc ?? 0,
    });
  }
  return reason("waitingSurplus", {
    available: Math.round(ctx.available),
    need: Math.round(threshold),
  });
}

function clearedTimers(consumer: AllocConsumer): ConsumerTimers {
  return { ...consumer.timers, pendingOnSince: null, pendingOffSince: null };
}

function sinceSeconds(from: number | null, now: number): number | null {
  return from === null ? null : (now - from) / 1000;
}

export function decisionOf(
  consumer: AllocConsumer,
  on: boolean,
  why: Reason,
  changed: boolean,
  value?: number,
): Decision {
  const decision: Decision = {
    consumer: consumer.id,
    action: on ? "on" : "off",
    changed,
    reason: why,
  };
  if (value !== undefined) decision.value = value;
  return decision;
}

export function reason(key: string, params?: Reason["params"]): Reason {
  return params ? { key: `core.reason.${key}`, params } : { key: `core.reason.${key}` };
}
