// Kurve des geplanten Ladestands (rein, ohne DOM): Lage von Linie, Ladespalten, PV-Streifen, Achse und
// Beschriftungen in Prozent der Fläche, die ablesbaren Viertelstunden und die Werte am Zeiger.
// Gezeichnet in `outlook-plan.ts`, Lage der Beschriftungen aus `outlook-plan-labels.ts`.
import type { AssetOutlook } from "@voltgate/sdk/schema";
import { slotAt, timeOfDay } from "@voltgate/sdk/view";
import type { Readout, ReadoutRow } from "@voltgate/ui";
import { kpiFormat, powerText } from "./format.js";
import { fullHour, type TextEnv } from "./outlook-model.js";
import {
  AROUND,
  boxOf,
  overlaps,
  placeLabel,
  SMALL_FONT,
  smallWidth,
  VALUE_FONT,
  type Anchor,
  type Box,
  type Spot,
} from "./outlook-plan-labels.js";
import {
  chargeEnd,
  earlyEnd,
  isPlanCharging,
  lowestOf,
  plannedMode,
  reserveAt,
  slotsOf,
  socAt,
  socText,
  type StoragePlan,
} from "./outlook-storage-model.js";

const QUARTER = 15 * 60_000;
const HOUR = 3_600_000;
const NS = "view-overview.outlook.plan";

/** Abschnitt in Prozent der Breite */
export interface Span {
  left: number;
  width: number;
}

export interface Column extends Span {
  mode: "charge" | "hold";
}

/** Punkt auf der Kurve mit seinem Wert; ohne freien Platz bleibt nur der Punkt */
export interface PlanPoint extends Anchor {
  text: string;
  spot: Spot | null;
}

export interface PlanChart {
  /** Punkte der Kurve in Prozent, `y` von oben */
  curve: Anchor[];
  columns: Column[];
  /** PV-Streifen; leer ohne Prognose */
  sun: Span[];
  /** Linie der Reserve, nur wenn der Plan sie erreicht */
  reserve: { y: number; text: string; spot: Spot | null } | null;
  points: PlanPoint[];
  /** Texte an den Linien bei 100 und 50 % */
  levels: { value: number; text: string }[];
  /** Marken zwischen „jetzt“ und dem Ende */
  marks: { left: number; label: string }[];
  end: string;
  /** Rest nach einem Plan, der vor den 24 h endet */
  rest: PlanRest | null;
}

/** Schraffierter Rest mit seinem Grund; ist er zu schmal für den Text, steht der in der Legende */
export interface PlanRest {
  left: number;
  text: string;
  fits: boolean;
}

/** Viertelstunde (am Anfang und Ende kürzer) mit dem Ladestand an beiden Rändern */
export interface PlanStep {
  start: number;
  end: number;
  from: number;
  to: number;
}

export function planChart(outlook: AssetOutlook, plan: StoragePlan, env: TextEnv): PlanChart {
  const scale = scaleOf(outlook);
  const at = (ts: number, value: number) => ({ x: scale(ts), y: round(100 - value) });
  const samples = stepsOf(plan).map(({ start, from }) => at(start, from));
  const points = pointsOf(outlook, plan, env);
  const rest = restOf(outlook, plan, env);
  return {
    rest,
    curve: plan.storage.soc.map(({ ts, value }) => at(ts, value)),
    ...{ columns: columnsOf(plan, scale), sun: sunOf(outlook, scale) },
    ...labelled(points, plan, { samples, env, rest }),
    ...axisOf(outlook, env, scale),
  };
}

/** Texte in der Fläche: zuerst die Werte an den Punkten, dann die Reserve und die Linien 100 und 50 % */
function labelled(points: Omit<PlanPoint, "spot">[], plan: StoragePlan, layout: Layout) {
  const { samples, env, rest } = layout;
  // Endet der Plan früher, entfallen die Linientexte, und der Text im Rest bleibt frei
  const levels = rest ? [] : [100, 50].map((value) => levelText(value, env.locale));
  const restBox = rest?.fits ? [{ left: rest.left, right: 100, top: -Infinity, bottom: 100 }] : [];
  const reserved = [...levels.map(({ box }) => box), ...restBox];
  const taken: Box[] = [];
  const placed = points.map((point) => {
    const options = { anchors: [point], places: AROUND, font: VALUE_FONT };
    const avoid = (boxes: Box[]) => placeLabel(point.text, options, [...taken, ...boxes], samples);
    // Ist neben den Linientexten kein Platz, geht der Wert vor
    const spot = avoid(reserved) ?? avoid([]);
    if (spot) taken.push(spot.box);
    return { ...point, spot };
  });
  const free = levels.filter(({ box }) => !taken.some((other) => overlaps(box, other)));
  const blocked = [...taken, ...restBox, ...free.map(({ box }) => box)];
  const shown = free.map(({ value, text }) => ({ value, text }));
  return { points: placed, levels: shown, reserve: reserveLine(plan, blocked, layout) };
}

type Scale = (ts: number) => number;

/** Zeitpunkt → Prozent der Breite */
function scaleOf({ from, to }: AssetOutlook): Scale {
  return (ts) => round(Math.min(1, Math.max(0, (ts - from) / (to - from))) * 100);
}

const round = (value: number) => Math.round(value * 100) / 100;

const spanOf = (slot: { start: number; end: number }, scale: Scale): Span => {
  const left = scale(slot.start);
  return { left, width: round(scale(slot.end) - left) };
};

/** Text an einer Linie: rechtsbündig direkt darunter */
function levelText(value: number, locale: string) {
  const text = socText(value, locale);
  const y = 100 - value;
  const { right, left, bottom, top } = boxOf({ x: 100, y }, LEVEL_PLACE, text, SMALL_FONT);
  const box = { left: 100 - (right - left), right: 100, top: y, bottom: y + bottom - top };
  return { value, text, box };
}

const LEVEL_PLACE = { align: "end", side: "below" } as const;

/** Ab dieser Breite in Prozent passt der Text umbrochen in den Rest */
const REST_MIN = 28;

/** Rest ohne Plan: Enden dort auch die Preise, fehlen sie, sonst gibt es nur noch keinen Plan */
function restOf(outlook: AssetOutlook, plan: StoragePlan, { t }: TextEnv): PlanRest | null {
  const end = earlyEnd(plan, outlook);
  if (end === null) return null;
  const pricesEnd = outlook.prices?.slots.at(-1)?.end;
  const unknown = pricesEnd !== undefined && pricesEnd < end + QUARTER;
  const left = scaleOf(outlook)(end);
  return {
    left,
    text: t(`${NS}.${unknown ? "noPrices" : "noPlan"}`),
    fits: 100 - left >= REST_MIN,
  };
}

function columnsOf({ strategy }: StoragePlan, scale: Scale): Column[] {
  return (["charge", "hold"] as const).flatMap((mode) =>
    slotsOf(strategy, mode).map((slot) => ({ mode, ...spanOf(slot, scale) })),
  );
}

/** Zeiten mit PV-Leistung, aneinanderstoßende zusammengefasst */
function sunOf({ pv }: AssetOutlook, scale: Scale): Span[] {
  const spans: { start: number; end: number }[] = [];
  for (const { start, end, value } of pv?.slots ?? []) {
    if (value <= 0) continue;
    const last = spans.at(-1);
    if (last && start <= last.end) last.end = Math.max(last.end, end);
    else spans.push({ start, end });
  }
  return spans.map((span) => spanOf(span, scale));
}

/**
 * Punkte mit Wert: jetzt (nicht, während der Plan lädt, dann steht der Ladestand im Kopf) und das
 * Ladeziel, sonst der Beginn des Haltens, sonst der Tiefststand
 */
function pointsOf(outlook: AssetOutlook, plan: StoragePlan, env: TextEnv) {
  const scale = scaleOf(outlook);
  const { storage } = plan;
  const key = keyTime(plan);
  const times = isPlanCharging(outlook) ? [key] : [outlook.from, key];
  return [...new Set(times.map((ts) => Math.max(ts, outlook.from)))].map((ts) => {
    const value = socAt(storage, ts);
    return { x: scale(ts), y: round(100 - value), text: socText(value, env.locale) };
  });
}

function keyTime({ strategy, storage }: StoragePlan): number {
  return chargeEnd(strategy) ?? slotsOf(strategy, "hold")[0]?.start ?? lowestOf(storage).ts;
}

interface Layout {
  samples: Anchor[];
  env: TextEnv;
  rest: PlanRest | null;
}

/** Gestrichelte Linie mit „Reserve 10 %“, wo die Kurve am wenigsten stört */
function reserveLine({ storage }: StoragePlan, taken: Box[], { samples, env }: Layout) {
  if (reserveAt(storage) === null) return null;
  const y = round(100 - storage.reserveSoc);
  const text = env.t(`${NS}.reserve`, { soc: socText(storage.reserveSoc, env.locale) });
  const anchors = [0, 20, 40, 60].map((x) => ({ x, y }));
  const places = (["above", "below"] as const).map((side) => ({ align: "start" as const, side }));
  const spot = placeLabel(text, { anchors, places, font: SMALL_FONT }, taken, samples);
  return { y, text, spot };
}

/** Abstand zwischen zwei Texten der Achse in Prozent */
const AXIS_GAP = 2;

/** Volle 6 Stunden der Anlage; zu nah an „jetzt“ oder am Ende entfallen sie */
function axisOf({ from, to }: AssetOutlook, env: TextEnv, scale: Scale) {
  const { t, timezone } = env;
  const end = timeOfDay(to, timezone);
  const first = smallWidth(t("view-overview.outlook.now")) + AXIS_GAP;
  const last = 100 - smallWidth(end) - AXIS_GAP;
  const marks = [];
  for (let ts = fullHour(from, timezone) + HOUR; ts < to; ts += HOUR) {
    const hour = Number(timeOfDay(ts, timezone).slice(0, 2));
    if (hour % 6 !== 0) continue;
    const label = hour === 0 ? t(`${NS}.midnight`) : String(hour);
    const [left, half] = [scale(ts), smallWidth(label) / 2];
    if (left - half >= first && left + half <= last) marks.push({ left, label });
  }
  return { marks, end };
}

/** Ablesbare Viertelstunden von jetzt bis zum Ende des Plans */
export function stepsOf({ storage }: StoragePlan): PlanStep[] {
  const last = storage.soc.at(-1)?.ts ?? 0;
  const steps: PlanStep[] = [];
  for (let start = storage.soc[0]?.ts ?? 0; start < last;) {
    const end = Math.min(quarterOf(start) + QUARTER, last);
    steps.push({ start, end, from: socAt(storage, start), to: socAt(storage, end) });
    start = end;
  }
  return steps;
}

/** Beginn der Viertelstunde; daran bleibt die Auswahl nach einem Neuladen hängen */
export const quarterOf = (ts: number) => ts - (ts % QUARTER);

/** Index der gleichen Viertelstunde in den neuen Schritten, `null` in der Vergangenheit */
export function stepIndex(steps: readonly PlanStep[], start: number): number | null {
  const index = steps.findIndex((step) => quarterOf(step.start) === quarterOf(start));
  return index === -1 ? null : index;
}

/** Gewählte Schritte: eine Viertelstunde (`from` = `to`) oder ein aufgezogener Zeitraum */
export interface StepRange {
  from: number;
  to: number;
}

/** Werte am Zeiger; ein Zeitraum zeigt nur Uhrzeiten und Ladestand */
export function planReadout(
  range: StepRange,
  { outlook, plan, steps }: { outlook: AssetOutlook; plan: StoragePlan; steps: PlanStep[] },
  env: TextEnv,
): Readout | null {
  const [first, last] = [steps[range.from], steps[range.to]];
  if (!first || !last) return null;
  const { t, locale, timezone } = env;
  const title = `${timeOfDay(first.start, timezone)}–${timeOfDay(last.end, timezone)}`;
  const [from, to] = [first.from, last.to].map((value) => String(Math.round(value)));
  const value = from === to ? socText(last.to, locale) : `${from} → ${socText(last.to, locale)}`;
  const level = { label: t(`${NS}.level`), value, color: "battery", mark: "line" as const };
  if (range.from !== range.to) return { title, rows: [level] };
  return { title, rows: [level, ...modeRow(plan, first, env), ...priceRow(outlook, first, env)] };
}

/** „Netzladen bis 4,0 kW“ (Obergrenze) bzw. „Aufheben“ */
function modeRow({ strategy, storage }: StoragePlan, step: PlanStep, env: TextEnv): ReadoutRow[] {
  const { t, locale } = env;
  const mode = plannedMode(strategy, step.start);
  if (mode === "normal") return [];
  const value =
    mode === "hold"
      ? t(`${NS}.active`)
      : t(`${NS}.upTo`, { power: powerText(storage.chargePowerW, locale) });
  return [{ label: t(`${NS}.${mode}`), value, color: "battery", mark: "box" }];
}

function priceRow({ prices }: AssetOutlook, step: PlanStep, env: TextEnv): ReadoutRow[] {
  const slot = slotAt(prices?.slots ?? [], step.start);
  if (!slot) return [];
  return [{ label: env.t(`${NS}.price`), value: kpiFormat(env.locale).price(slot.value) }];
}

/** Zusammenfassung als zugänglicher Name: Ladestand jetzt und am Ende, Zeiten mit Laden und Halten */
export function planLabel(outlook: AssetOutlook, plan: StoragePlan, env: TextEnv): string {
  const { t, locale, timezone } = env;
  const { soc } = plan.storage;
  const [first, last] = [soc[0], soc.at(-1)];
  const summary = t(`${NS}.summary`, {
    now: socText(first?.value ?? 0, locale),
    time: timeOfDay(last?.ts ?? outlook.to, timezone),
    end: socText(last?.value ?? 0, locale),
  });
  const times = (["charge", "hold"] as const).flatMap((mode) => {
    const spans = slotsOf(plan.strategy, mode).map(
      ({ start, end }) => `${timeOfDay(start, timezone)}–${timeOfDay(end, timezone)}`,
    );
    return spans.length > 0 ? [`${t(`${NS}.${mode}`)} ${spans.join(", ")}`] : [];
  });
  return [summary, ...times].join(". ");
}
