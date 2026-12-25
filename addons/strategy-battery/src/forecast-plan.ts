// Planung der Strategie `forecast` (rein, ohne Kontext und Zustand): Viertelstunden von jetzt bis
// zum Ende von Tarif, Prognose bzw. 24 h. Die Vorausrechnung des Speichers mit Bedarf und PV zeigt
// Lücken (Energie, die aus dem Netz käme). Je Schritt wird für die Lücke mit dem größten Vorteil in
// der günstigsten Viertelstunde davor eingelagert, wenn sich das nach Wirkungsgrad und Mindestvorteil
// lohnt; dann wird neu gerechnet. Energie, die in i eingelagert wird, landet in der nächsten offenen
// Lücke, darum zählen nur Viertelstunden nach der letzten offenen Lücke vor j. Mit `saveForLater` ist
// auch Halten in i ein Kandidat: Der Speicher entlädt dort nicht, der Bedarf kommt zum Preis p_i aus
// dem Netz (ohne Verlust), und die Energie bleibt für die teurere Lücke.
import { quarters, slotEnergy, type ImageSlot } from "@voltgate/sdk/worker";

/** Wirkungsgrad Netz → Speicher (fest, nicht einstellbar) */
export const GRID_EFFICIENCY = 0.85;
/** Mindestvorteil [ct/kWh] gegenüber dem Preis der Lücke */
export const MIN_GAIN_CT = 1;
/** Kleinere Schritte plant die Rechnung nicht ein (gegen Leerschritte) */
export const MIN_STEP_WH = 10;
/** Ab hier gilt eine Lücke als offen (Rundungsreste darunter) */
const OPEN_GAP_WH = 0.1;
const HOUR_MS = 3_600_000;
export const HORIZON_MS = 24 * HOUR_MS;

export interface ForecastInput {
  now: number;
  /** Preise [ct/kWh] */
  tariff: readonly ImageSlot[];
  /** PV-Prognose [W] */
  forecast: readonly ImageSlot[];
  /** Erwarteter Bedarf des Hauses [W] in der Viertelstunde von `ts` */
  demandAt: (ts: number) => number;
  /** Anteil dieses Speichers an Bedarf und PV (0–1) */
  share: number;
  capacityWh: number;
  /** Ladestand jetzt [%] */
  soc: number;
  /** Untergrenze der Rechnung [%] */
  reserveSoc: number;
  /** Netzladen höchstens bis [%] */
  maxSoc: number;
  /** Ladeleistung aus dem Netz [W] */
  chargePowerW: number;
  /** Halten in günstigen Viertelstunden einplanen (Standard aus) */
  saveForLater?: boolean;
}

/** Viertelstunde des Plans (die erste beginnt jetzt, die letzte endet am Horizont) */
export interface PlanQuarter {
  start: number;
  end: number;
  price: number | null;
  demandWh: number;
  pvWh: number;
  /** Höchstens aus dem Netz einlagerbar [Wh] */
  maxStoreWh: number;
  /** Eingeplant eingelagert [Wh]; aus dem Netz kommt `chargeWh / GRID_EFFICIENCY` */
  chargeWh: number;
  /** Halten eingeplant (gilt nur ohne Netzladen in der Viertelstunde) */
  hold: boolean;
}

/** Laden bzw. Halten in Viertelstunde `at` für die Lücke in Viertelstunde `gap` (Indizes) */
export interface Assignment {
  kind: "charge" | "hold";
  at: number;
  gap: number;
  /** Energie für die Lücke [Wh] */
  wh: number;
  /** Beim Halten: günstige offene Lücken zwischen `at` und `gap`, die mithalten */
  chain?: number[];
}

/** Warum kein Netzladen geplant ist */
export type NoChargeReason = "covered" | "notWorth" | "full";

export interface ForecastStats {
  demandWh: number;
  pvWh: number;
  /** Eingelagert aus dem Netz [Wh] */
  storedWh: number;
  /** Bezogen aus dem Netz fürs Laden [Wh] */
  gridWh: number;
  /** Ladestand nach der letzten Netzladung [%]; ohne Netzladen `null` */
  targetSoc: number | null;
  /** Dauer der Viertelstunden mit Halten [ms] */
  holdMs: number;
  /** Ohne Netzladen und Halten der Grund, sonst `null` */
  reason: NoChargeReason | null;
}

export interface ForecastPlan {
  quarters: PlanQuarter[];
  /** Energie im Speicher zu Beginn jeder Viertelstunde und am Ende [Wh] */
  energy: number[];
  assignments: Assignment[];
  stats: ForecastStats;
}

/** Grenzen der Rechnung [Wh] */
interface Limits {
  capacity: number;
  reserve: number;
  max: number;
  start: number;
  efficiency: number;
  saveForLater: boolean;
}

interface Simulation {
  energy: number[];
  /** Lücke je Viertelstunde [Wh] */
  gaps: number[];
  /** Entladung je Viertelstunde [Wh] */
  discharge: number[];
}

export function planForecast(input: ForecastInput): ForecastPlan {
  const list = quartersOf(input);
  const limits = limitsOf(input);
  let sim = simulate(list, limits);
  const assignments: Assignment[] = [];
  for (let step = 0; step < 4 * list.length; step++) {
    const next = nextAssignment(list, sim, limits);
    if (!next) break;
    apply(list, next);
    assignments.push(next);
    sim = simulate(list, limits);
  }
  const stats = statsOf(list, sim, limits);
  return { quarters: list, energy: sim.energy, assignments, stats };
}

function apply(list: PlanQuarter[], next: Assignment): void {
  if (next.kind === "charge") list[next.at].chargeWh += next.wh;
  for (const k of next.kind === "hold" ? [next.at, ...(next.chain ?? [])] : []) {
    list[k].hold = true;
  }
}

/** Ende des Plans: jetzt + 24 h, Ende des Tarifs bzw. der Prognose (das frühere) */
export function horizonOf(input: Pick<ForecastInput, "now" | "tariff" | "forecast">): number {
  const lastEnd = (slots: readonly ImageSlot[]) =>
    slots.reduce((max, slot) => Math.max(max, slot.end), -Infinity);
  return Math.min(input.now + HORIZON_MS, lastEnd(input.tariff), lastEnd(input.forecast));
}

function quartersOf(input: ForecastInput): PlanQuarter[] {
  return quarters(input.now, horizonOf(input), input.tariff).map((slot) => {
    const hours = (slot.end - slot.start) / HOUR_MS;
    return {
      ...slot,
      demandWh: Math.max(0, input.demandAt(slot.start)) * input.share * hours,
      pvWh: Math.max(0, slotEnergy(input.forecast, slot.start, slot.end)) * input.share,
      maxStoreWh: input.chargePowerW * hours * GRID_EFFICIENCY,
      chargeWh: 0,
      hold: false,
    };
  });
}

function limitsOf(input: ForecastInput): Limits {
  const capacity = input.capacityWh;
  const of = (percent: number) => (Math.min(100, Math.max(0, percent)) / 100) * capacity;
  return {
    ...{ capacity, reserve: of(input.reserveSoc), max: of(input.maxSoc) },
    ...{ start: of(input.soc), efficiency: GRID_EFFICIENCY },
    saveForLater: input.saveForLater === true,
  };
}

/**
 * Vorausrechnung: ohne Vorgabe deckt der Speicher den Bedarf bis zur Reserve (liegt er darunter,
 * entlädt er nicht), der Rest ist die Lücke; PV-Überschuss lädt bis zur Kapazität. Mit Netzladen
 * entlädt er nicht, Bedarf über der PV kommt aus dem Netz. Beim Halten lädt und entlädt er nicht.
 */
function simulate(list: readonly PlanQuarter[], limits: Limits): Simulation {
  const sim: Simulation = { energy: [limits.start], gaps: [], discharge: [] };
  list.forEach((quarter, i) => {
    const step = stepOf(quarter, sim.energy[i], limits);
    sim.energy.push(step.next);
    sim.gaps.push(step.gap);
    sim.discharge.push(step.discharge);
  });
  return sim;
}

function stepOf(quarter: PlanQuarter, energy: number, limits: Limits) {
  if (quarter.chargeWh > 0) {
    const surplus = Math.max(0, quarter.pvWh - quarter.demandWh);
    const next = Math.min(energy + surplus + quarter.chargeWh, limits.capacity);
    return { next, gap: 0, discharge: 0 };
  }
  if (quarter.hold) return { next: energy, gap: 0, discharge: 0 };
  const raw = energy + quarter.pvWh - quarter.demandWh;
  const floor = Math.min(energy, limits.reserve);
  const next = Math.min(Math.max(raw, floor), limits.capacity);
  return { next, gap: Math.max(0, floor - raw), discharge: Math.max(0, energy - next) };
}

/** Laden bzw. Halten mit dem größten Vorteil (Preis der Lücke minus Kosten je kWh) */
function nextAssignment(
  list: readonly PlanQuarter[],
  sim: Simulation,
  limits: Limits,
): Assignment | null {
  const window = windowStarts(sim.gaps);
  let best: Candidate | null = null;
  for (const gap of gapsOf(list, sim)) {
    const candidate = bestCandidate(list, sim, limits, { j: gap, from: window[gap] });
    if (candidate && (!best || candidate.gain > best.gain)) best = candidate;
  }
  if (!best) return null;
  const { kind, at, gap, wh, chain } = best;
  return kind === "hold" ? { kind, at, gap, wh, chain } : { kind, at, gap, wh };
}

interface Candidate extends Assignment {
  cost: number;
  gain: number;
}

/** Kandidat in `i` für die Lücke `j` mit Platz (`room`) und Grenze „höchstens bis“ (`cap`) */
interface Slot {
  i: number;
  j: number;
  room: number;
  cap: number;
  gapPrice: number;
}

/**
 * Günstige offene Lücken zwischen `i` und `j`: Halten in `i` erreicht `j` nur, wenn sie mithalten
 * (sonst nähmen sie die Energie auf). Kosten der Kette = teuerste ihrer Viertelstunden.
 */
interface Chain {
  gaps: number[];
  cost: number;
  /** Entladung der Kette, die mitwandert [Wh] */
  shift: number;
}

/** Indizes der Lücken mit Preis, teuerste zuerst */
function gapsOf(list: readonly PlanQuarter[], sim: Simulation): number[] {
  return sim.gaps
    .map((gap, j) => ({ gap, j, price: list[j].price }))
    .filter((entry) => entry.gap > OPEN_GAP_WH && entry.price !== null)
    .sort((a, b) => (b.price ?? 0) - (a.price ?? 0))
    .map((entry) => entry.j);
}

/**
 * Günstigster Kandidat für die Lücke `j`, bei Gleichstand der spätere und Halten vor Laden. Laden
 * nur im Fenster nach der letzten offenen Lücke davor (`from`); Halten auch davor über eine Kette
 * günstiger Lücken. Rückwärts, damit Platz (`room`, bis zur Kapazität über alle Viertelstunden bis
 * `j`) und Grenze „höchstens bis“ (`cap`, am Ende jeder Viertelstunde mit Netzladen ab `i`) in einem
 * Durchlauf mitlaufen.
 */
function bestCandidate(
  list: readonly PlanQuarter[],
  sim: Simulation,
  limits: Limits,
  { j, from }: { j: number; from: number },
): Candidate | null {
  const gapPrice = list[j].price ?? -Infinity;
  const search: Search = { room: Infinity, cap: Infinity, from, chain: emptyChain() };
  let best: Candidate | null = null;
  for (let i = j - 1; i >= 0; i--) {
    search.room = Math.min(search.room, limits.capacity - sim.energy[i + 1]);
    const slot = { i, j, room: search.room, cap: search.cap, gapPrice };
    best = cheaper(best, candidateAt(list, sim, limits, slot, search));
    if (sim.gaps[i] > OPEN_GAP_WH && !extendChain(search.chain, list, sim, slot)) break;
  }
  return best;
}

/** Laufender Stand der Rückwärtssuche */
interface Search {
  room: number;
  cap: number;
  from: number;
  chain: Chain;
}

function emptyChain(): Chain {
  return { gaps: [], cost: -Infinity, shift: 0 };
}

/** Bester Kandidat in `i` (Halten vor Laden); führt die Grenze „höchstens bis“ mit */
function candidateAt(
  list: readonly PlanQuarter[],
  sim: Simulation,
  limits: Limits,
  slot: Slot,
  search: Search,
): Candidate | null {
  const hold = holdAt(list, sim, limits, slot, search.chain);
  const cap = Math.min(slot.cap, limits.max - sim.energy[slot.i + 1]);
  if (list[slot.i].chargeWh > 0) search.cap = cap;
  if (slot.i < search.from) return hold;
  return cheaper(hold, chargeAt(list, sim, limits, { ...slot, cap }));
}

/** Nimmt die offene Lücke `i` in die Kette, wenn sie günstig genug ist; sonst Ende der Suche */
function extendChain(
  chain: Chain,
  list: readonly PlanQuarter[],
  sim: Simulation,
  slot: Slot,
): boolean {
  const price = list[slot.i].price;
  if (price === null || price + MIN_GAIN_CT >= slot.gapPrice) return false;
  chain.gaps.push(slot.i);
  chain.cost = Math.max(chain.cost, price);
  chain.shift += sim.discharge[slot.i];
  return true;
}

/** Der günstigere Kandidat; bei Gleichstand der bisherige (spätere bzw. Halten) */
function cheaper(best: Candidate | null, next: Candidate | null): Candidate | null {
  return next && (!best || next.cost < best.cost) ? next : best;
}

/** Laden in `i`: Kosten `p_i / η` */
function chargeAt(
  list: readonly PlanQuarter[],
  sim: Simulation,
  limits: Limits,
  slot: Slot,
): Candidate | null {
  const price = list[slot.i].price;
  const cost = price === null ? Infinity : price / limits.efficiency;
  if (cost + MIN_GAIN_CT >= slot.gapPrice) return null;
  const wh = chargeAmount(list, sim, limits, slot);
  if (wh <= MIN_STEP_WH) return null;
  return { kind: "charge", at: slot.i, gap: slot.j, wh, cost, gain: slot.gapPrice - cost };
}

/**
 * Halten in `i` (samt Kette): Kosten `p_i` bzw. die teuerste Viertelstunde der Kette, ohne Verlust.
 * Nur, wenn der Speicher in `i` entladen würde und die ganze Entladung bis `j` Platz hat (sonst
 * verdrängt sie PV-Überschuss).
 */
function holdAt(
  list: readonly PlanQuarter[],
  sim: Simulation,
  limits: Limits,
  slot: Slot,
  chain: Chain,
): Candidate | null {
  const quarter = list[slot.i];
  const own = sim.discharge[slot.i];
  if (!limits.saveForLater || quarter.hold || quarter.chargeWh > 0 || own <= 0) return null;
  const cost = Math.max(quarter.price ?? Infinity, chain.cost);
  const shift = own + chain.shift;
  if (cost + MIN_GAIN_CT >= slot.gapPrice || shift > Math.min(slot.room, slot.cap)) return null;
  const lift = Math.max(0, limits.reserve - sim.energy[slot.j]);
  const wh = Math.min(shift, sim.gaps[slot.j] + lift);
  if (wh <= MIN_STEP_WH) return null;
  const base = { kind: "hold" as const, at: slot.i, gap: slot.j, wh, cost };
  return { ...base, gain: slot.gapPrice - cost, chain: [...chain.gaps] };
}

/** Je Viertelstunde der Beginn ihres Fensters: eins nach der letzten offenen Lücke davor */
function windowStarts(gaps: readonly number[]): number[] {
  const starts: number[] = [];
  let from = 0;
  gaps.forEach((gap, j) => {
    starts.push(from);
    if (gap > OPEN_GAP_WH) from = j + 1;
  });
  return starts;
}

/**
 * Einlagerbar in `i` für die Lücke `j` [Wh]. Laden in `i` hebt die Entladung dort auf (`shift`), die
 * ebenfalls bis `j` mitwandert; Energie unter der Reserve deckt nichts (`lift`). Grenzen:
 * Ladeleistung, „höchstens bis“ (`cap`) und Platz bis `j` (`room`, sonst ginge PV-Überschuss
 * verloren).
 */
function chargeAmount(
  list: readonly PlanQuarter[],
  sim: Simulation,
  limits: Limits,
  { i, j, room, cap }: Slot,
): number {
  const shift = list[i].chargeWh > 0 ? 0 : sim.discharge[i];
  const lift = Math.max(0, limits.reserve - sim.energy[j]);
  return Math.min(
    sim.gaps[j] + lift - shift,
    list[i].maxStoreWh - list[i].chargeWh,
    cap - shift,
    room - shift,
  );
}

function statsOf(list: readonly PlanQuarter[], sim: Simulation, limits: Limits): ForecastStats {
  const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
  const storedWh = sum(list.map((q) => q.chargeWh));
  const last = list.findLastIndex((q) => q.chargeWh > 0);
  const holdMs = sum(list.filter((q) => q.hold && q.chargeWh === 0).map((q) => q.end - q.start));
  return {
    demandWh: sum(list.map((q) => q.demandWh)),
    pvWh: sum(list.map((q) => q.pvWh)),
    storedWh,
    gridWh: storedWh / limits.efficiency,
    targetSoc: last < 0 ? null : (sim.energy[last + 1] / limits.capacity) * 100,
    holdMs,
    reason: storedWh > 0 || holdMs > 0 ? null : noChargeReason(sim, limits),
  };
}

function noChargeReason(sim: Simulation, limits: Limits): NoChargeReason {
  if (!sim.gaps.some((gap) => gap > MIN_STEP_WH)) return "covered";
  return limits.start >= limits.max - limits.capacity / 100 ? "full" : "notWorth";
}
