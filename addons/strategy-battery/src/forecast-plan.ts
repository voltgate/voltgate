// Planung der Strategie `forecast` (rein, ohne Kontext und Zustand): Viertelstunden von jetzt bis
// zum Ende von Tarif, Prognose bzw. 48 h (das früheste). Welche Viertelstunden aus dem Netz laden bzw.
// halten, entscheidet die Kostenrechnung in forecast-optimizer.ts; hier stehen Eingaben, die
// Vorausrechnung des Speichers mit Bedarf und PV (Lücken = Energie, die aus dem Netz käme) und die
// Kennzahlen. Beim Netzladen gilt die Ladeleistung für PV und Netz zusammen, das Netz liefert also nur
// den Rest; lädt allein die PV, gilt keine Grenze. Mit `saveForLater` darf der Speicher auch halten: Er entlädt dort nicht, der Bedarf
// kommt aus dem Netz (ohne Verlust), und die Energie bleibt für eine teurere Lücke.
import { quarters, slotEnergy, type ImageSlot } from "@voltgate/sdk/worker";
import { optimize } from "./forecast-optimizer.js";

/** Wirkungsgrad Netz → Speicher (fest, nicht einstellbar) */
export const GRID_EFFICIENCY = 0.85;
/** Mindestvorteil [ct/kWh] gegenüber dem Preis der Lücke */
export const MIN_GAIN_CT = 1;
/** Kleinere Energien plant die Rechnung nicht ein bzw. zählt sie nicht als Lücke */
export const MIN_STEP_WH = 10;
const HOUR_MS = 3_600_000;
/** Längster Plan; darüber sind Verbrauchs- und PV-Prognose zu ungenau */
export const HORIZON_MS = 48 * HOUR_MS;
/** Zeitraum der Kennzahlen, gleich dem der Vorschau (der Core schneidet den Ausblick auf 24 h) */
export const STATS_MS = 24 * HOUR_MS;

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
  /** Höchstens aus dem Netz einlagerbar [Wh]: Ladeleistung ohne den PV-Überschuss */
  maxStoreWh: number;
  /** Eingeplant eingelagert [Wh]; aus dem Netz kommt `chargeWh / GRID_EFFICIENCY` */
  chargeWh: number;
  /** Halten eingeplant (nie zusammen mit Netzladen) */
  hold: boolean;
}

/** Warum kein Netzladen geplant ist */
export type NoChargeReason = "covered" | "notWorth" | "full";

/** Kennzahlen der nächsten 24 h (`STATS_MS`); nur `reason` gilt für den ganzen Plan */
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
  /** Ohne Netzladen und Halten im ganzen Plan der Grund, sonst `null` */
  reason: NoChargeReason | null;
}

export interface ForecastPlan {
  quarters: PlanQuarter[];
  /** Energie im Speicher zu Beginn jeder Viertelstunde und am Ende [Wh] */
  energy: number[];
  /** Grenzen der Rechnung (für `servedGaps`) */
  limits: Limits;
  stats: ForecastStats;
}

/** Grenzen der Rechnung [Wh] */
export interface Limits {
  capacity: number;
  reserve: number;
  max: number;
  start: number;
  saveForLater: boolean;
}

interface Simulation {
  energy: number[];
  /** Lücke je Viertelstunde [Wh] */
  gaps: number[];
}

export function planForecast(input: ForecastInput): ForecastPlan {
  const list = quartersOf(input);
  const limits = limitsOf(input);
  optimize(list, limits);
  const sim = simulate(list, limits);
  const stats = statsOf(list, sim, limits, input.now + STATS_MS);
  return { quarters: list, energy: sim.energy, limits, stats };
}

/** Lücke, die Netzladen bzw. Halten deckt */
export interface ServedGap {
  start: number;
  end: number;
  price: number | null;
  wh: number;
}

/**
 * Wofür der Plan jetzt lädt bzw. hält: Lücken, die ohne jedes Netzladen (bzw. Halten) offen wären,
 * bis zum nächsten Netzladen (bzw. Halten) nach der ersten davon
 */
export function servedGaps(plan: ForecastPlan, kind: "charge" | "hold"): ServedGap[] {
  const { quarters: list, limits } = plan;
  const active = (q: PlanQuarter) => (kind === "charge" ? q.chargeWh > 0 : q.hold);
  const without = list.map((q) => ({
    ...q,
    ...(kind === "charge" ? { chargeWh: 0 } : { hold: false }),
  }));
  const now = simulate(list, limits).gaps;
  const saved = simulate(without, limits).gaps.map((gap, i) =>
    active(list[i]) ? 0 : gap - now[i],
  );
  const first = saved.findIndex((wh) => wh > MIN_STEP_WH);
  if (first < 0) return [];
  const next = list.findIndex((q, i) => i > first && active(q));
  return list
    .map(({ start, end, price }, i) => ({ start, end, price, wh: saved[i] }))
    .slice(first, next < 0 ? undefined : next)
    .filter((gap) => gap.wh > MIN_STEP_WH);
}

/** Ende des Plans: jetzt + 48 h, Ende des Tarifs bzw. der Prognose (das frühere) */
export function horizonOf(input: Pick<ForecastInput, "now" | "tariff" | "forecast">): number {
  const lastEnd = (slots: readonly ImageSlot[]) =>
    slots.reduce((max, slot) => Math.max(max, slot.end), -Infinity);
  return Math.min(input.now + HORIZON_MS, lastEnd(input.tariff), lastEnd(input.forecast));
}

function quartersOf(input: ForecastInput): PlanQuarter[] {
  return quarters(input.now, horizonOf(input), input.tariff).map((slot) => {
    const hours = (slot.end - slot.start) / HOUR_MS;
    const demandWh = Math.max(0, input.demandAt(slot.start)) * input.share * hours;
    const pvWh = Math.max(0, slotEnergy(input.forecast, slot.start, slot.end)) * input.share;
    return {
      ...{ ...slot, demandWh, pvWh },
      maxStoreWh: maxStoreOf(input.chargePowerW, hours, pvWh - demandWh),
      chargeWh: 0,
      hold: false,
    };
  });
}

/** Höchstens aus dem Netz einlagerbar [Wh]: Die Ladeleistung gilt für PV und Netz zusammen */
function maxStoreOf(chargePowerW: number, hours: number, surplusWh: number): number {
  return Math.max(0, chargePowerW * hours - Math.max(0, surplusWh)) * GRID_EFFICIENCY;
}

function limitsOf(input: ForecastInput): Limits {
  const capacity = input.capacityWh;
  const of = (percent: number) => (Math.min(100, Math.max(0, percent)) / 100) * capacity;
  return {
    ...{ capacity, reserve: of(input.reserveSoc), max: of(input.maxSoc) },
    start: of(input.soc),
    saveForLater: input.saveForLater === true,
  };
}

/** Vorausrechnung des Speichers mit den Vorgaben der Viertelstunden */
function simulate(list: readonly PlanQuarter[], limits: Limits): Simulation {
  const sim: Simulation = { energy: [limits.start], gaps: [] };
  list.forEach((quarter, i) => {
    const step = stepOf(quarter, sim.energy[i], limits);
    sim.energy.push(step.next);
    sim.gaps.push(step.gap);
  });
  return sim;
}

/**
 * Energie am Ende der Viertelstunde und Lücke, ausgehend von `energy` [Wh]. Ohne Vorgabe deckt der
 * Speicher den Bedarf bis zur Reserve (liegt er darunter, entlädt er nicht), der Rest ist die Lücke;
 * PV-Überschuss lädt bis zur Kapazität. Netzladen läuft mit voller Leistung nur so lange wie nötig:
 * In diesem Anteil der Viertelstunde kommt der Bedarf über der PV aus dem Netz, danach entlädt der
 * Speicher wieder. Beim Halten lädt und entlädt er nicht. `charged` ist die Energie am Ende des
 * Netzladens samt PV.
 */
export function stepOf(quarter: PlanQuarter, energy: number, limits: Limits) {
  if (quarter.hold) return { next: energy, gap: 0, charged: energy };
  const share = chargeShare(quarter);
  const net = quarter.pvWh - quarter.demandWh;
  const charged = Math.min(energy + quarter.chargeWh + share * Math.max(0, net), limits.capacity);
  const raw = charged + (1 - share) * net;
  const floor = Math.min(charged, limits.reserve);
  const next = Math.min(Math.max(raw, floor), limits.capacity);
  return { next, gap: Math.max(0, floor - raw), charged };
}

/** Energie im Speicher am Ende des Netzladens der laufenden Viertelstunde, PV eingerechnet [Wh] */
export function chargePeak({ quarters: [current], energy: [start], limits }: ForecastPlan): number {
  return current ? stepOf(current, start, limits).charged : start;
}

/** Anteil der Viertelstunde mit Netzladen (0–1) */
export function chargeShare({ chargeWh, maxStoreWh }: PlanQuarter): number {
  return chargeWh > 0 ? Math.min(1, chargeWh / maxStoreWh) : 0;
}

function statsOf(
  list: readonly PlanQuarter[],
  sim: Simulation,
  limits: Limits,
  until: number,
): ForecastStats {
  const shown = list.filter((q) => q.start < until);
  const storedWh = sum(shown.map((q) => q.chargeWh));
  const last = shown.findLastIndex((q) => q.chargeWh > 0);
  const planned = list.some((q) => q.chargeWh > 0 || q.hold);
  return {
    demandWh: sum(shown.map((q) => q.demandWh)),
    pvWh: sum(shown.map((q) => q.pvWh)),
    storedWh,
    gridWh: storedWh / GRID_EFFICIENCY,
    targetSoc: last < 0 ? null : (sim.energy[last + 1] / limits.capacity) * 100,
    holdMs: sum(shown.filter((q) => q.hold).map((q) => q.end - q.start)),
    reason: planned ? null : noChargeReason(sim, limits),
  };
}

const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);

function noChargeReason(sim: Simulation, limits: Limits): NoChargeReason {
  if (!sim.gaps.some((gap) => gap > MIN_STEP_WH)) return "covered";
  return limits.start >= limits.max - limits.capacity / 100 ? "full" : "notWorth";
}
