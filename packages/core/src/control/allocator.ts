// Verteilung des PV-Überschusses nach Entscheidung 19 (Plan): reine Funktion ohne Uhr und I/O.
// available = −grid − batteryTerm + Σ(Leistung eingeschalteter Smart-Verbraucher) − reserve.
// Dazu die Grenzen der Stromkreise auf dem Pfad (`circuits.ts`) und die Phasen der Wallbox. Der
// Ladestrom steigt im laufenden Betrieb höchstens alle `CURRENT_RAISE_MS` und sinkt höchstens alle
// `CURRENT_LOWER_MS`; an einer Grenze (Stromkreis, Höchstleistung) sinkt er sofort.
// Schutzgrenze (→ ADR-015): Mindestlaufzeit, Sperrzeit und die Verzögerung automatischer
// Phasenwechsel wirken für Entscheidungen der Regelung (Smart und Vorgaben) mindestens
// `MIN_SWITCH_INTERVAL_MS`, auch bei kleineren Einstellungen. Modi An/Aus, Stromkreisgrenzen und
// fest eingestellte Phasen gehen darüber hinweg, ebenso der sichere Zustand und Rückschaltungen bei
// „ignorieren“ (beide nach `allocate`). Nach einer Abschaltung an einer Stromkreisgrenze bleibt ein
// Verbraucher in jedem Modus mindestens `LIMIT_OFF_MS` aus. Lädt ein Speicher aus dem Netz
// (`withoutCharge`), zählen laufende Verbraucher gegen die Last ohne das Netzladen, alles Neue gegen die
// wirkliche (`rooms.ts`).
import {
  NOMINAL_VOLTAGE,
  type ConsumerMode,
  type Decision,
  type ImageCharger,
  type ManualPolicy,
  type OutlookThreshold,
  type PhaseSwitch,
  type Reason,
  type SafeState,
} from "@voltgate/sdk/schema";
import {
  isRestingStatus,
  NO_CAP,
  type Bound,
  type Cap,
  type Headrooms,
  type Load,
} from "./circuits.js";
import {
  choosePhases,
  type PendingPhases,
  type PhaseInput,
  type Phases,
  type PhaseTimers,
} from "./phases.js";
import { Rooms } from "./rooms.js";

/** Mindestabstand zwischen zwei Erhöhungen des Ladestroms (Smart und `min-power`) */
export const CURRENT_RAISE_MS = 30_000;
/** Mindestabstand zwischen zwei Senkungen des Ladestroms, solange keine Grenze greift */
export const CURRENT_LOWER_MS = 10_000;
/** So viel früher darf der Strom sinken, damit ein Takt von knapp 10 s keinen Zyklus auslässt */
const CURRENT_LOWER_TOLERANCE_MS = 1000;

/** Untergrenze für Mindestlaufzeit, Sperrzeit und Verzögerung automatischer Phasenwechsel */
export const MIN_SWITCH_INTERVAL_MS = 60_000;
const MIN_SWITCH_INTERVAL_S = MIN_SWITCH_INTERVAL_MS / 1000;

/** So lange bleibt ein Verbraucher nach einer Abschaltung an einer Stromkreisgrenze mindestens aus */
export const LIMIT_OFF_MS = 5 * 60_000;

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
  /** Letzte Erhöhung des Ladestroms der Wallbox */
  currentRaisedAt: number | null;
  /** Letzte Senkung des Ladestroms nach Überschuss (nicht gespeichert) */
  currentLoweredAt: number | null;
  /** Bis dahin keine Phasenwechsel (nach einem abgebrochenen Wechsel) */
  phaseBlockedUntil: number | null;
  /** Letzte Abschaltung an einer Stromkreisgrenze (Sperre `LIMIT_OFF_MS`) */
  limitOffAt: number | null;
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
  /**
   * Aktuelle Last [W], gemessen bzw. geschätzt; `null`, solange das Gerät nicht „an“ meldet. Eine
   * Größe für Kreislast, Abzug, Prüfung der Grenze und Überschuss (`loadNow` in `cycle.ts`)
   */
  load: number | null;
  /** Zustand am Gerät aktuell; sonst keine Befehle */
  reachable: boolean;
  /** Unter der Adresse antwortet ein anderes Gerät (Werte `error`, also nicht erreichbar) */
  identityMismatch?: boolean;
  /** Der Modus stammt aus einer Handschaltung am Gerät */
  manual?: boolean;
  /** Am Gerät eingestellter Strom einer Handschaltung „An“ [A]: Obergrenze (→ ADR-015) */
  manualCurrent?: number;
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
  /** Ein Speicher hat keine gültige Messung: nichts wird eingeschaltet */
  batteryUnmeasured?: boolean;
  reserve: number;
  /** In Prioritätsreihenfolge */
  consumers: readonly AllocConsumer[];
  /** Spielraum der Grenzen (wird nicht verändert) */
  headrooms: Headrooms;
  /** Spielraum ohne das laufende Netzladen; nur gesetzt, wenn ein Speicher aus dem Netz lädt */
  withoutCharge?: Headrooms;
}

/** Über einer Grenze zurückgeregelt, mit Warnung: im Modus `on`, im sicheren Zustand in jedem Modus */
export interface LimitViolation {
  consumer: string;
  node: string;
  mode: ConsumerMode;
  /** Ohne das laufende Netzladen hätte er Platz und ginge an: Der Speicher weicht */
  yields?: boolean;
}

export interface AllocResult {
  available: number;
  decisions: Decision[];
  timers: Map<string, ConsumerTimers>;
  violations: LimitViolation[];
  /** Knoten, deren Grenze in diesem Zyklus gekürzt oder ein Einschalten verhindert hat */
  limiting: string[];
  /** Spielraum mit der wirklichen Last, der nach der Verteilung übrig ist */
  headrooms: Headrooms;
}

/** Ergebnis für einen Verbraucher: Entscheidung, belegte Leistung, neue Zeiten */
export interface Step {
  decision: Decision;
  occupied: number;
  timers: ConsumerTimers;
  /** Knoten, dessen Grenze ein Verbraucher im Modus `on` verletzt hätte */
  violation?: string;
  /** → `LimitViolation.yields` */
  yields?: boolean;
}

interface Context {
  now: number;
  available: number;
  /** Ladeleistung der Batterie, die wegen ihres Vorrangs nicht zählt */
  withheld: number;
  batteries: readonly BatteryInput[];
  batteryUnmeasured: boolean;
  /** Kleinster Spielraum der Grenzen auf dem Pfad des Verbrauchers */
  cap: Cap;
  /** Namen der Knoten mit Grenze (für Begründungen) */
  names: ReadonlyMap<string, string>;
}

/** Was Prüfung und Sperre an einer Grenze brauchen (auch im sicheren Zustand) */
export type LimitContext = Pick<Context, "now" | "cap" | "names">;

/** Namen der Knoten mit Grenze */
export function limitNodeNames(headrooms: Headrooms): Map<string, string> {
  return new Map([...headrooms].map(([id, room]) => [id, room.name]));
}

export function allocate(input: AllocInput): AllocResult {
  const rooms = new Rooms(input.headrooms, input.withoutCharge);
  const base = baseContext(input);
  let available = baseAvailable(input) + reclaimed(input.consumers);
  const start = available;
  const result: AllocResult = {
    ...{ available: 0, decisions: [], timers: new Map(), violations: [], limiting: [] },
    headrooms: rooms.left(),
  };
  for (const consumer of input.consumers) rooms.reserve(consumer.path, runningLoad(consumer));
  for (const consumer of input.consumers) {
    rooms.release(consumer.path, runningLoad(consumer));
    const ctx = { ...base, available, cap: consumerCap(consumer, rooms) };
    const step = decide(consumer, ctx);
    available -= step.occupied;
    collect(result, consumer, withYield(consumer, step, ctx, rooms), ctx.cap);
    rooms.occupy(consumer.path, decidedLoad(consumer, step.decision));
  }
  return { ...result, available: Math.round(start) };
}

/** Last eines laufenden Verbrauchers, den sein Modus nicht ausschaltet, mit dem bisherigen Strom */
function runningLoad(consumer: AllocConsumer): Load {
  const stays = consumer.on && consumer.mode !== "off";
  return decidedLoad(consumer, { action: stays ? "on" : "off" });
}

/** Wer an ist, zählt beim Netzladen gegen die Last ohne den Speicher, alle übrigen gegen die wirkliche */
function consumerCap(consumer: AllocConsumer, rooms: Rooms): Cap {
  const real = rooms.cap(consumer.path);
  const without = consumer.on ? rooms.capWithoutCharge(consumer.path) : null;
  if (!without) return real;
  return consumer.charger ? keptCap(without, real, consumer.charger) : without;
}

/** Eine laufende Wallbox behält höchstens ihren Strom; mehr bekommt sie nur unter der wirklichen Last */
function keptCap(without: Cap, real: Cap, charger: ChargerInput): Cap {
  const a = Math.max(real.a, charger.current);
  const w = Math.max(real.w, chargerPower(charger.current, charger));
  const node = a < without.a || w < without.w ? real.node : without.node;
  return { ...without, a: Math.min(without.a, a), w: Math.min(without.w, w), node };
}

/** Abgewiesen im Modus `on`: Ginge er ohne das Netzladen sofort an, soll der Speicher weichen */
function withYield(consumer: AllocConsumer, step: Step, ctx: Context, rooms: Rooms): Step {
  const without = rooms.capWithoutCharge(consumer.path);
  if (!step.violation || consumer.on || !without || isRestingCharger(consumer)) return step;
  const blocked = blockedReason(consumer) ?? limitHold(consumer, ctx);
  return blocked || overLimit(consumer, without) ? step : { ...step, yields: true };
}

/** Teil des Kontexts, der für alle Verbraucher eines Zyklus gleich ist */
function baseContext(input: AllocInput): Omit<Context, "available" | "cap"> {
  return {
    ...{ now: input.now, withheld: withheldCharge(input.batteries), batteries: input.batteries },
    batteryUnmeasured: input.batteryUnmeasured === true,
    names: limitNodeNames(input.headrooms),
  };
}

function collect(result: AllocResult, consumer: AllocConsumer, step: Step, cap: Cap): void {
  result.decisions.push(step.decision);
  result.timers.set(consumer.id, step.timers);
  const { id, mode } = consumer;
  if (step.violation) {
    const violation = { consumer: id, node: step.violation, mode };
    result.violations.push(step.yields ? { ...violation, yields: true } : violation);
  }
  const node = limitingNode(consumer, step.decision, cap);
  if (node !== null && !result.limiting.includes(node)) result.limiting.push(node);
}

/**
 * Knoten, dessen Grenze die Entscheidung bestimmt hat: Begründung „Grenze“ (Aus statt An bzw.
 * verhindertes Einschalten) oder eine Wallbox, deren Strom der Spielraum unter ihr Maximum drückt
 */
function limitingNode(consumer: AllocConsumer, decision: Decision, cap: Cap): string | null {
  if (decision.reason.key === reason("circuitUnmeasured").key) return cap.unmeasured;
  // Ohne Messung entscheidet nur der engste gemessene Kreis; sonst ist er der engste überhaupt
  if (decision.reason.key === reason("circuitLimit").key) return cap.measured.node;
  if (cap.node === null) return null;
  const { charger } = consumer;
  if (!charger || decision.action !== "on" || decision.value === undefined) return null;
  const phased = {
    ...consumer,
    charger: { ...charger, phases: decision.phases ?? charger.phases },
  };
  const capped = chargerCap(phased, cap);
  return capped < maxCurrentOf(phased) && decision.value >= capped ? cap.node : null;
}

/**
 * Wallbox ohne Auto bzw. mit vollem Auto: Sie belegt an den Grenzen nichts, auch freigegeben. Der Abzug ihrer Last
 * entfällt dann ebenso (`cycleHeadrooms`), sonst entstünde Spielraum, den es nicht gibt. Nicht
 * erreichbar ist ihr Zustand unbekannt, dann bleibt ihr Strom belegt.
 */
export function isRestingCharger(consumer: AllocConsumer): boolean {
  return consumer.reachable && isRestingStatus(consumer.charger?.status);
}

/** Last nach der Entscheidung: Wallbox mit ihrem Strom, Schaltgerät mit Last bzw. Bedarf */
export function decidedLoad(
  consumer: AllocConsumer,
  decision: Pick<Decision, "action" | "value" | "phases">,
): Load {
  if (decision.action === "off" || isRestingCharger(consumer)) return { w: 0, a: 0 };
  const { charger } = consumer;
  if (charger) {
    const a = decision.value ?? charger.current;
    return { w: a * NOMINAL_VOLTAGE * (decision.phases ?? charger.phases), a };
  }
  const w = positiveLoad(consumer) ?? limitNeedOf(consumer) ?? 0;
  return { w, a: w / NOMINAL_VOLTAGE };
}

/** Last eines laufenden Verbrauchers; `null` bei 0 W (z. B. Thermostat aus): dann zählt sein Bedarf */
function positiveLoad(consumer: AllocConsumer): number | null {
  return consumer.load !== null && consumer.load > 0 ? consumer.load : null;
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
    .reduce((sum, consumer) => sum + (consumer.load ?? 0), 0);
}

function decide(consumer: AllocConsumer, ctx: Context): Step {
  if (!consumer.reachable) return unreachable(consumer);
  const missing = unmeasuredReason(ctx);
  if (missing) return unmeasured(consumer, missing, ctx);
  if (consumer.mode !== "smart") return forced(consumer, ctx);
  if (consumer.charger && !hasVehicle(consumer.charger)) return noVehicle(consumer);
  // Eine blockierte Wallbox braucht erst den Wechsel auf eine Phase, dann gilt die Vorgabe wieder
  if (consumer.directive && !chargerBlocked(consumer))
    return directed(consumer, consumer.directive, ctx);
  return consumer.charger ? phased(consumer, consumer.charger, ctx) : smart(consumer, ctx);
}

/**
 * Vorgabe einer Strategie im Modus Smart: wie Modus `on` bzw. `off`, aber unter den Grenzen der
 * Stromkreise, mit Mindestlaufzeit und Sperrzeit (→ ADR-014) und mit der Begründung der Vorgabe.
 * Die Leistung bleibt belegt.
 */
function directed(consumer: AllocConsumer, directive: ConsumerDirective, ctx: Context): Step {
  const forceOff = directive.kind === "force-off";
  const over = overLimit(consumer, ctx.cap);
  if (over && (consumer.on || !forceOff)) return limitedOff(consumer, over, ctx);
  if (forceOff) return directedOff(consumer, directive.reason, ctx);
  const blocked = limitHold(consumer, ctx) ?? (consumer.on ? null : offTimeHold(consumer, ctx.now));
  if (blocked) return idle(consumer, "off", blocked);
  const { charger } = consumer;
  if (charger) return directedCharger(consumer, charger, directive, ctx);
  const occupied = positiveLoad(consumer) ?? needOf(consumer) ?? 0;
  const decision = decisionOf(consumer, true, directive.reason, !consumer.on);
  return { decision, occupied, timers: clearedTimers(consumer) };
}

/** `force-off`: ein laufender Verbraucher bleibt bis zum Ende der Mindestlaufzeit an */
function directedOff(consumer: AllocConsumer, why: Reason, ctx: Context): Step {
  const hold = consumer.on ? runtimeHold(consumer, ctx.now) : null;
  if (!hold) return idle(consumer, "off", why);
  return stayOn(consumer, needOf(consumer) ?? 0, ctx, hold, clearedTimers(consumer));
}

function directedCharger(
  consumer: AllocConsumer,
  charger: ChargerInput,
  directive: ConsumerDirective,
  ctx: Context,
): Step {
  const wanted = directedCurrent(consumer, directive, ctx);
  const floor = directive.kind === "force-on" ? wanted : directiveMinimum(consumer, directive);
  const { current, timers } = limitCurrentChange(consumer, wanted, floor, ctx);
  const changed = !consumer.on || current !== charger.current;
  const decision = decisionOf(consumer, true, directive.reason, changed, current);
  return { decision, occupied: chargerPower(current, charger), timers };
}

interface CurrentChange {
  current: number;
  timers: ConsumerTimers;
}

/** Strom einer laufenden Wallbox: Erhöhen und Senken je mit Mindestabstand; Einschalten sofort */
function limitCurrentChange(
  consumer: AllocConsumer,
  wanted: number,
  floor: number,
  ctx: Context,
): CurrentChange {
  const before = consumer.charger?.current ?? 0;
  if (!consumer.on || wanted === before)
    return { current: wanted, timers: clearedTimers(consumer) };
  if (wanted > before) return raisedCurrent(consumer, wanted, Math.max(before, floor), ctx.now);
  return loweredCurrent(consumer, wanted, before, ctx);
}

/**
 * Senken höchstens alle `CURRENT_LOWER_MS`, das setzt `currentLoweredAt`. Bis dahin bleibt der
 * bisherige Strom, aber nie über dem Spielraum der Grenzen und der Höchstleistung.
 */
function loweredCurrent(
  consumer: AllocConsumer,
  wanted: number,
  before: number,
  ctx: Context,
): CurrentChange {
  const timers = clearedTimers(consumer);
  const last = consumer.timers.currentLoweredAt;
  if (last === null || ctx.now - last >= CURRENT_LOWER_MS - CURRENT_LOWER_TOLERANCE_MS)
    return { current: wanted, timers: { ...timers, currentLoweredAt: ctx.now } };
  return { current: Math.min(before, forcedCurrent(consumer, ctx.cap)), timers };
}

/** Erhöhen höchstens alle `CURRENT_RAISE_MS`, das setzt `currentRaisedAt`; bis dahin gilt `kept` */
function raisedCurrent(
  consumer: AllocConsumer,
  wanted: number,
  kept: number,
  now: number,
): CurrentChange {
  const timers = clearedTimers(consumer);
  const last = consumer.timers.currentRaisedAt;
  if (last === null || now - last >= CURRENT_RAISE_MS) {
    return { current: wanted, timers: { ...timers, currentRaisedAt: now } };
  }
  return { current: Math.min(wanted, kept), timers };
}

/** Mindeststrom einer Vorgabe `min-power` */
function directiveMinimum(consumer: AllocConsumer, directive: ConsumerDirective): number {
  const phases = consumer.charger?.phases ?? 3;
  return Math.ceil((directive.value ?? 0) / (NOMINAL_VOLTAGE * phases));
}

/** Mindestlaufzeit noch nicht erreicht: Begründung, sonst `null` */
function runtimeHold(consumer: AllocConsumer, now: number): Reason | null {
  const minRuntime = Math.max(consumer.params.minRuntime, MIN_SWITCH_INTERVAL_S);
  const runFor = sinceSeconds(consumer.timers.since, now);
  if (runFor === null || runFor >= minRuntime) return null;
  return reason("minRuntime", { seconds: Math.ceil(minRuntime - runFor) });
}

/** Sperrzeit nach dem Ausschalten noch nicht vorbei: Begründung, sonst `null` */
export function offTimeHold(consumer: AllocConsumer, now: number): Reason | null {
  const minOffTime = Math.max(consumer.params.minOffTime, MIN_SWITCH_INTERVAL_S);
  const offFor = sinceSeconds(consumer.timers.lastOff, now);
  if (offFor === null || offFor >= minOffTime) return null;
  return reason("minOffTime", { seconds: Math.ceil(minOffTime - offFor) });
}

/**
 * Sperre nach einer Abschaltung an einer Stromkreisgrenze, nur für Verbraucher, die aus sind:
 * Begründung, sonst `null`. Hat der Pfad keine Grenze mehr, gilt sie als gewöhnliche Sperrzeit.
 */
export function limitHold(consumer: AllocConsumer, ctx: LimitContext): Reason | null {
  if (consumer.on) return null;
  const lock = Math.max(consumer.params.minOffTime, LIMIT_OFF_MS / 1000);
  const offFor = sinceSeconds(consumer.timers.limitOffAt, ctx.now);
  if (offFor === null || offFor >= lock) return null;
  const seconds = Math.ceil(lock - offFor);
  const { node } = ctx.cap;
  if (node === null) return reason("minOffTime", { seconds });
  return reason("circuitLimitHold", { circuit: ctx.names.get(node) ?? node, seconds });
}

/** `force-on`: höchster Strom; `min-power`: mindestens die Vorgabe, bei Überschuss mehr */
function directedCurrent(
  consumer: AllocConsumer,
  directive: ConsumerDirective,
  ctx: Context,
): number {
  if (directive.kind === "force-on") return forcedCurrent(consumer, ctx.cap);
  const minimum = directiveMinimum(consumer, directive);
  const upper = Math.min(maxCurrentOf(consumer), chargerCap(consumer, ctx.cap));
  return Math.min(Math.max(chargerCurrent(consumer, ctx.available, ctx.cap), minimum), upper);
}

/** Smart: Bedarf prüfen (auch gegen die Grenzen), dann ein- bzw. ausschalten */
function smart(consumer: AllocConsumer, ctx: Context): Step {
  const need = needOf(consumer);
  if (need === null) return idle(consumer, "off", reason("noPower"));
  const over = overLimit(consumer, ctx.cap);
  if (over) return limitedOff(consumer, over, ctx);
  const blocked = blockedReason(consumer) ?? limitHold(consumer, ctx);
  if (blocked) return idle(consumer, "off", blocked);
  return consumer.on ? running(consumer, need, ctx) : waiting(consumer, need, ctx);
}

/** Wallbox: erst die Phasen wählen (nicht während einer Sperre), dann wie jeder Smart-Verbraucher */
function phased(consumer: AllocConsumer, charger: ChargerInput, ctx: Context): Step {
  const blockedUntil = consumer.timers.phaseBlockedUntil;
  if (blockedUntil !== null && blockedUntil > ctx.now) return smart(consumer, ctx);
  const input = phaseInput(consumer, charger, ctx);
  const choice = choosePhases(input, ctx.available, ctx.now, consumer.timers);
  const switched = choice.phases !== charger.phases;
  const adjusted = {
    ...consumer,
    charger: { ...charger, phases: choice.phases },
    // Ein Wechsel pausiert die Wallbox: Der Strom für die neuen Phasen gilt ohne Mindestabstand
    timers: { ...consumer.timers, ...choice.timers, ...(switched && { currentLoweredAt: null }) },
  };
  const step = smart(adjusted, ctx);
  return switched ? withPhases(step, choice.phases) : withPending(step, choice.pending);
}

/** Entscheidung mit Phasenwechsel */
function withPhases(step: Step, phases: Phases): Step {
  const why = reason("phaseSwitch", { phases });
  return { ...step, decision: { ...step.decision, phases, changed: true, reason: why } };
}

/**
 * Wartet der Phasenwechsel noch, steht er als Grund da: statt „Überschuss“ und „Wartet auf
 * Überschuss“ immer, statt „Ausschalten in …“ nur, wenn er früher kommt
 */
function withPending(step: Step, pending: PendingPhases | undefined): Step {
  if (!pending) return step;
  const { key, params } = step.decision.reason;
  const sooner = key === reason("offDelay").key && pending.seconds < Number(params?.seconds);
  if (!sooner && key !== reason("surplus").key && key !== reason("waitingSurplus").key) return step;
  const why = reason(`phasePending${pending.phases}`, { seconds: pending.seconds });
  return { ...step, decision: { ...step.decision, reason: why } };
}

/** Zeiten und Schwellen der Phasenwahl (die Zeiten wirken nur im Modus `auto`) */
function phaseInput(consumer: AllocConsumer, charger: ChargerInput, ctx: Context): PhaseInput {
  const ready = readyToStart(consumer, charger, ctx);
  return {
    ...{ setting: consumer.params.phaseSwitch, ...phaseTimes(consumer, ready) },
    ...{ switchable: charger.switchable, phases: charger.phases, minCurrent: charger.minCurrent },
    onePhaseFrom: ready
      ? shareOf(consumer, needOf(withChargerPhases(consumer, 1)) ?? 0)
      : charger.minCurrent * NOMINAL_VOLTAGE,
    maxPhases: chargerBlocked(withChargerPhases(consumer, 3)) ? 1 : 3,
  };
}

/** Vor dem Start ohne Verzögerung; der Abstand beträgt immer mindestens `MIN_SWITCH_INTERVAL_MS` */
function phaseTimes(consumer: AllocConsumer, ready: boolean): Pick<PhaseInput, "delay" | "gap"> {
  if (ready) return { delay: 0, gap: MIN_SWITCH_INTERVAL_S };
  const delay = Math.max(consumer.params.phaseSwitchDelay, MIN_SWITCH_INTERVAL_S);
  return { delay, gap: delay };
}

/**
 * Die Wallbox lädt nicht und dürfte starten. Während einer Sperre (`minOffTime`, Grenze) gilt die
 * volle Verzögerung, sonst wechselte sie bei schwankendem Überschuss jede Minute ohne zu laden.
 */
function readyToStart(consumer: AllocConsumer, charger: ChargerInput, ctx: Context): boolean {
  if (consumer.on || charger.status === "charging") return false;
  return !offTimeHold(consumer, ctx.now) && !limitHold(consumer, ctx);
}

function withChargerPhases<T extends Pick<AllocConsumer, "charger">>(
  consumer: T,
  phases: number,
): T {
  const { charger } = consumer;
  return charger ? { ...consumer, charger: { ...charger, phases } } : consumer;
}

/** Zustand am Gerät unbekannt: keine Befehle; seine Leistung bleibt belegt */
function unreachable(consumer: AllocConsumer): Step {
  const decision = decisionOf(consumer, consumer.on, unreachableReason(consumer), false);
  const occupied = consumer.mode === "smart" && consumer.on ? (consumer.load ?? 0) : 0;
  return { decision, occupied, timers: clearedTimers(consumer) };
}

/** Messung eines Kreises auf dem Pfad bzw. eines Speichers fehlt: Begründung, sonst `null` */
function unmeasuredReason(ctx: Context): Reason | null {
  const node = ctx.cap.unmeasured;
  if (node !== null) return reason("circuitUnmeasured", { circuit: ctx.names.get(node) ?? node });
  return ctx.batteryUnmeasured ? reason("batteryUnmeasured") : null;
}

/**
 * Ohne Messung wird nichts eingeschaltet (auch nicht im Modus `on` oder per Vorgabe): Aus bleibt aus,
 * An bleibt an, eine Wallbox erhöht ihren Strom nicht. Die Grenzen der gemessenen Kreise auf dem
 * Pfad gelten weiter. Die Leistung eines Smart-Verbrauchers bleibt belegt.
 */
function unmeasured(consumer: AllocConsumer, why: Reason, ctx: Context): Step {
  if (!consumer.on) return idle(consumer, "off", why);
  const over = overLimit(consumer, ctx.cap.measured);
  if (over) return limitedOff(consumer, over, ctx);
  const blocked = blockedReason(consumer);
  if (blocked) return idle(consumer, "off", blocked);
  return unmeasuredOn(consumer, why, ctx);
}

/** Wallbox: höchstens der bisherige Strom, aber nicht unter `minCurrent` (dann lädt sie nicht mehr) */
function unmeasuredOn(consumer: AllocConsumer, why: Reason, ctx: Context): Step {
  const smart = consumer.mode === "smart";
  const { charger } = consumer;
  if (!charger) return { ...idle(consumer, "on", why), occupied: smart ? (consumer.load ?? 0) : 0 };
  const wanted = smart
    ? chargerCurrent(consumer, ctx.available, ctx.cap)
    : forcedCurrent(consumer, ctx.cap);
  const current = Math.max(charger.minCurrent, Math.min(wanted, charger.current));
  const decision = decisionOf(consumer, true, why, current !== charger.current, current);
  const occupied = smart ? chargerPower(current, charger) : 0;
  return { decision, occupied, timers: clearedTimers(consumer) };
}

/** Modus `on`/`off` umgeht die Verteilung; die Leistung steckt bereits im Netzwert */
function forced(consumer: AllocConsumer, ctx: Context): Step {
  const on = consumer.mode === "on";
  if (on) {
    const over = overLimit(consumer, ctx.cap);
    if (over) return limitedOff(consumer, over, ctx);
    const blocked = blockedReason(consumer) ?? limitHold(consumer, ctx);
    if (blocked) return idle(consumer, "off", blocked);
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

/**
 * Höchster erlaubter Strom (Modus `on`): `maxCurrent` bzw. Höchstleistung, höchstens bis zur Grenze.
 * Nach einer Handschaltung gilt zusätzlich der am Gerät eingestellte Strom.
 */
function forcedCurrent(consumer: AllocConsumer, cap: Cap): number {
  const { manualCurrent = Infinity, charger } = consumer;
  const chosen = Math.max(manualCurrent, charger?.minCurrent ?? 0);
  return Math.min(maxCurrentOf(consumer), chargerCap(consumer, cap), chosen);
}

/**
 * Knoten der Grenze auf dem Pfad, unter die der Verbraucher nicht passt, sonst `null`. Läuft das
 * Gerät, zählt seine Last (sie ist im Spielraum genau einmal abgezogen), sonst sein Bedarf. Ist der
 * Bedarf nicht bekannt, passt er nicht, solange die Grenze schon ohne ihn überschritten ist.
 */
export function overLimit(consumer: AllocConsumer, cap: Bound): string | null {
  const { charger } = consumer;
  if (charger) return charger.minCurrent <= chargerCap(consumer, cap) ? null : cap.node;
  const w = consumer.load ?? limitNeedOf(consumer) ?? 0;
  return w <= cap.w && w / NOMINAL_VOLTAGE <= cap.a ? null : cap.node;
}

/**
 * Aus wegen einer Grenze; war der Verbraucher an, beginnt die Sperre `LIMIT_OFF_MS`. Im Modus `on`
 * ist es eine Verletzung (Warnung im Log).
 */
export function limitedOff(consumer: AllocConsumer, node: string, ctx: LimitContext): Step {
  const why = reason("circuitLimit", { circuit: ctx.names.get(node) ?? node });
  const violation = consumer.mode === "on" ? { violation: node } : {};
  const step = { ...idle(consumer, "off", why), ...violation };
  if (!consumer.on) return step;
  return { ...step, timers: { ...step.timers, limitOffAt: ctx.now } };
}

/** Höchster Strom der Wallbox unter den Grenzen (pro Phase) */
export function chargerCap(consumer: AllocConsumer, cap: Bound): number {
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
export function needOf(consumer: NeedInput): number | null {
  const { charger, params } = consumer;
  if (charger) return Math.max(chargerPower(charger.minCurrent, charger), params.minPower ?? 0);
  return params.nominalPower ?? consumer.learnedPower;
}

/**
 * Bedarf für die Grenzen der Stromkreise: Wallbox wie `needOf`, sonst der höhere Wert aus Nennleistung
 * und gelernter Leistung, damit eine zu niedrige Nennleistung nicht immer wieder an die Grenze führt
 */
export function limitNeedOf(consumer: NeedInput): number | null {
  if (consumer.charger) return needOf(consumer);
  const { nominalPower } = consumer.params;
  if (nominalPower === null || consumer.learnedPower === null) return needOf(consumer);
  return Math.max(nominalPower, consumer.learnedPower);
}

/** Was Bedarf und Schwelle eines Verbrauchers bestimmt */
export type NeedInput = Pick<AllocConsumer, "params" | "learnedPower" | "charger">;

/** Anteil des Bedarfs, der als Überschuss da sein muss: `need × sunShare` */
function shareOf(consumer: Pick<AllocConsumer, "params">, need: number): number {
  return (need * consumer.params.sunShare) / 100;
}

/** Bedarf beim Start: Eine umschaltbare Wallbox beginnt bei `auto` mit einer Phase */
function startNeedOf(consumer: NeedInput): number | null {
  if (!consumer.charger?.switchable) return needOf(consumer);
  return needOf(withChargerPhases(consumer, consumer.params.phaseSwitch === "3" ? 3 : 1));
}

/**
 * Einschaltschwelle im Modus Smart wie in der Regelung: `startNeedOf × sunShare`; `null` ohne
 * bekannte Leistung (auch für den Ausblick, → `control/outlook.ts`)
 */
export function switchOnThresholdOf(consumer: NeedInput): number | null {
  const need = startNeedOf(consumer);
  return need === null ? null : shareOf(consumer, need);
}

/** Schwelle mit Bedarf, Sonnenanteil und Herkunft des Bedarfs für den Ausblick */
export function outlookThreshold(consumer: NeedInput): OutlookThreshold {
  const need = startNeedOf(consumer);
  const watts = switchOnThresholdOf(consumer);
  return { watts, need, sunShare: consumer.params.sunShare, basis: needBasis(consumer, need) };
}

/** Herkunft des Bedarfs: Grenzen der Wallbox, Nennleistung oder gelernte Leistung */
function needBasis(consumer: NeedInput, need: number | null): OutlookThreshold["basis"] {
  if (consumer.charger) return "charger";
  if (consumer.params.nominalPower !== null) return "nominal";
  return need === null ? null : "learned";
}

/** Aus: einschalten, wenn `available ≥ need × sunShare` für `onDelay` gilt */
function waiting(consumer: AllocConsumer, need: number, ctx: Context): Step {
  const threshold = shareOf(consumer, need);
  const timers = { ...consumer.timers, pendingOffSince: null };
  if (ctx.available < threshold) {
    const why = shortfallReason(ctx, missingThreshold(consumer, threshold, ctx.available));
    return {
      decision: decisionOf(consumer, false, why, false),
      occupied: 0,
      timers: { ...timers, pendingOnSince: null },
    };
  }
  const blocked = offTimeHold(consumer, ctx.now);
  if (blocked)
    return { decision: decisionOf(consumer, false, blocked, false), occupied: 0, timers };
  return pendingOn(consumer, need, ctx, timers);
}

/** Schwelle für die Begründung: die des Starts, außer sie ist erreicht und nur die Phasen passen nicht */
function missingThreshold(consumer: AllocConsumer, threshold: number, available: number): number {
  const start = switchOnThresholdOf(consumer) ?? threshold;
  return available < start ? start : threshold;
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
  const threshold = shareOf(consumer, need);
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
  const why = shortfallReason(ctx, shareOf(consumer, need));
  const decision = decisionOf(consumer, false, why, true);
  return { decision, occupied: 0, timers: { ...timers, pendingOffSince: null } };
}

/** Grund, (noch) nicht auszuschalten, oder `null` */
function holdReason(consumer: AllocConsumer, now: number, timers: ConsumerTimers): Reason | null {
  const runtime = runtimeHold(consumer, now);
  if (runtime) return runtime;
  const { offDelay } = consumer.params;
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
    const occupied = positiveLoad(consumer) ?? need;
    return { decision: decisionOf(consumer, true, why, false), occupied, timers };
  }
  const wanted = chargerCurrent(consumer, ctx.available, ctx.cap);
  const change = limitCurrentChange(consumer, wanted, charger.minCurrent, ctx);
  const { current } = change;
  const { currentRaisedAt, currentLoweredAt } = change.timers;
  const next = { ...timers, currentRaisedAt, currentLoweredAt };
  const decision = decisionOf(consumer, true, why, current !== charger.current, current);
  return { decision, occupied: chargerPower(current, charger), timers: next };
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

type ChargerLimits = Pick<AllocConsumer, "charger" | "params">;

/** `maxPower` liegt unter der kleinsten Ladeleistung mit den aktuellen Phasen: Laden geht nicht */
export function chargerBlocked(consumer: ChargerLimits): boolean {
  const { charger } = consumer;
  return charger !== undefined && maxCurrentOf(consumer) < charger.minCurrent;
}

/** Begründung für eine blockierte Wallbox, sonst `null` */
export function blockedReason(consumer: ChargerLimits): Reason | null {
  const { charger, params } = consumer;
  if (!charger || !chargerBlocked(consumer)) return null;
  const minPower = Math.round(chargerPower(charger.minCurrent, charger));
  return reason("chargerBelowMinimum", { maxPower: params.maxPower ?? 0, minPower });
}

/** `maxCurrent` der Wallbox, begrenzt durch `maxPower` (dann auch unter `minCurrent`) */
export function maxCurrentOf(consumer: ChargerLimits): number {
  const charger = consumer.charger;
  if (!charger) return 0;
  const { maxPower } = consumer.params;
  const byPower =
    maxPower === null ? Infinity : Math.floor(maxPower / (NOMINAL_VOLTAGE * charger.phases));
  return Math.min(Math.max(charger.minCurrent, charger.maxCurrent), byPower);
}

/**
 * Wirksame Grenzen einer Wallbox für das Abbild der Strategien: aktuelle Phasen, Mindestleistung wie
 * `needOf`, Höchstleistung aus `maxCurrentOf` (also mit `minPower`/`maxPower`), 0 W für eine
 * blockierte Wallbox; sonst `null`
 */
export function chargerBounds(consumer: NeedInput): ImageCharger | null {
  const { charger } = consumer;
  if (!charger) return null;
  return {
    phases: charger.phases,
    minPower: needOf(consumer) ?? 0,
    maxPower: chargerBlocked(consumer) ? 0 : chargerPower(maxCurrentOf(consumer), charger),
  };
}

function chargerPower(current: number, charger: ChargerInput): number {
  return current * NOMINAL_VOLTAGE * charger.phases;
}

function hasVehicle(charger: ChargerInput): boolean {
  return !isRestingStatus(charger.status);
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

/** „nicht erreichbar“ bzw. „anderes Gerät unter dieser Adresse“ */
export function unreachableReason(consumer: AllocConsumer): Reason {
  return reason(consumer.identityMismatch ? "identityMismatch" : "unreachable");
}

export function reason(key: string, params?: Reason["params"]): Reason {
  return params ? { key: `core.reason.${key}`, params } : { key: `core.reason.${key}` };
}
