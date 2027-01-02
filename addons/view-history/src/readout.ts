// Inhalt der Karte am Zeiger (rein): Werte zu einem Zeitpunkt des Tages bzw. Energie eines Zeitraums,
// beim Haus je eingeschalteter Reihe, bei den Geräten die größten Verbraucher; bei Woche, Monat und
// Jahr die Energie der gewählten Balken
import type { EnergyBucket, EnergyReport, EnergyTotals } from "@voltgate/sdk/schema";
import { energyRatios } from "@voltgate/sdk/view";
import { formatValue, type Readout, type ReadoutRow } from "@voltgate/ui";
import {
  duration,
  earningsText,
  MAX_ENTRIES,
  money,
  percent,
  READOUT_KEYS,
  sharesOf,
  type Scope,
  type SeriesDef,
  type Translate,
} from "./model.js";
import { energyBetween, socChange, sumAt, sumOf, type DaySamples, type Energy } from "./samples.js";

/** Werte des Tages mit der Ansicht und den Reihen, für die sie geladen wurden */
export interface DayInput {
  samples: DaySamples;
  scope: Scope;
  /** Eingeschaltete Reihen */
  defs: readonly SeriesDef[];
}

export interface TextEnv {
  t: Translate;
  locale: string;
  timezone: string;
}

/** Darunter zeigt die Karte 0 W bzw. 0 Wh; ein Gerät gilt als aus */
const ZERO = 0.5;

/** Werte zum Zeitpunkt mit diesem Index */
export function pointReadout(index: number, input: DayInput, env: TextEnv): Readout {
  const { samples, defs } = input;
  const time = timeText(samples.timestamps[index] ?? 0, env);
  const title = env.t("view-history.readout.time", { time });
  const valueOf = (def: SeriesDef) => sumAt(samples, def.keys, index);
  if (input.scope === "house")
    return { title, rows: defs.map((def) => houseRow(def, valueOf(def), env)) };
  const devices = defs.map((def) => ({ def, value: valueOf(def) }));
  return { title, ...deviceRows(devices, "W", env) };
}

/**
 * Höchste Zahl an Zeilen, die die Karte zu diesen Reihen zeigt. Beim Haus hat der Zeitraum am meisten:
 * Batterie mit zwei Zeilen, statt „Netz“ die Einspeisung, dazu immer Netzbezug und Autarkie.
 */
export function readoutRows(scope: Scope, defs: readonly SeriesDef[]): number {
  if (scope === "devices") return Math.min(defs.length, MAX_ENTRIES + 1);
  return defs.length + (defs.some((def) => def.id === "battery") ? 1 : 0) + 2;
}

/** Minuten eines Zeitraums als Index, `to` zählt nicht mit */
interface Span {
  from: number;
  to: number;
}

type EnergyOf = (keys: readonly string[]) => Energy | null;

/** Energie der Minuten von `span.from` bis vor `span.to` */
export function rangeReadout(span: Span, input: DayInput, env: TextEnv): Readout {
  const { samples, defs } = input;
  const at = (index: number) => samples.timestamps[index] ?? 0;
  const title = rangeTitle(at(span.from), at(span.to), env);
  const energyOf: EnergyOf = (keys) => energyBetween(sumOf(samples, keys), span.from, span.to);
  if (input.scope === "house") return { title, rows: houseRangeRows(span, input, energyOf, env) };
  const devices = defs.map((def) => ({ def, value: energyOf(def.keys)?.positive ?? null }));
  return { title, ...deviceRows(devices, "Wh", env) };
}

/** Eingeschaltete Reihen, darunter Netzbezug und Autarkie (mit und ohne Chip „Netz“) */
function houseRangeRows(
  span: Span,
  { samples, defs }: DayInput,
  energyOf: EnergyOf,
  env: TextEnv,
): ReadoutRow[] {
  const rowsOf = (def: SeriesDef) =>
    def.id === "soc"
      ? [socRow(def, socChange(sumOf(samples, def.keys), span.from, span.to), env)]
      : energyRows(def, energyOf(def.keys), env);
  const grid = defs.find((def) => def.id === "grid");
  const rows = defs.filter((def) => def !== grid).flatMap(rowsOf);
  return [...rows, ...balanceRows(energyOf, grid, env)];
}

/** „09:30–11:20 · 1 h 50 min“ */
function rangeTitle(from: number, to: number, env: TextEnv): string {
  return env.t("view-history.readout.range", {
    ...{ from: timeText(from, env), to: timeText(to, env) },
    duration: duration((to - from) / 1000, env.t),
  });
}

/** Änderung des Ladestands mit Vorzeichen, z. B. „+40 %“ */
function socRow(def: SeriesDef, change: number | null, env: TextEnv): ReadoutRow {
  const options = {
    style: "percent",
    maximumFractionDigits: 0,
    signDisplay: "exceptZero",
  } as const;
  const format = new Intl.NumberFormat(env.locale, options);
  const value = change === null ? "–" : format.format(change / 100);
  return seriesRow(def, env.t("view-history.readout.battery"), value);
}

/** Zeilen einer Reihe: Batterie getrennt nach Laden und Entladen, sonst eine */
function energyRows(def: SeriesDef, energy: Energy | null, env: TextEnv): ReadoutRow[] {
  const row = (label: string, wh: number | null) =>
    seriesRow(def, label, amount(wh, "Wh", env.locale));
  if (def.id === "battery")
    return [
      row(env.t("view-history.readout.batteryCharged"), energy?.negative ?? null),
      row(env.t("view-history.readout.batteryDischarged"), energy?.positive ?? null),
    ];
  return [row(def.label, def.id === "consumption" ? netOf(energy) : (energy?.positive ?? null))];
}

/** Verbrauch aus der Bilanz: Messfehler können einzelne Minuten negativ machen */
function netOf(energy: Energy | null): number | null {
  return energy && Math.max(0, energy.positive - energy.negative);
}

/**
 * Netzbezug und Autarkie, mit dem Chip „Netz“ auch die Einspeisung. Der Verbrauch zählt nur Minuten
 * mit Netzwert, sonst wäre die Autarkie bei Lücken im Netz zu hoch.
 */
function balanceRows(
  energyOf: EnergyOf,
  gridDef: SeriesDef | undefined,
  env: TextEnv,
): ReadoutRow[] {
  const grid = energyOf(READOUT_KEYS.slice(0, 1));
  const [gridImport, gridExport] = [grid?.positive ?? 0, grid?.negative ?? 0];
  const consumption = netOf(energyOf(READOUT_KEYS)) ?? 0;
  const { autarky } = energyRatios({ consumption, gridImport, pv: 0, gridExport });
  const row = (key: string, value: string): ReadoutRow => {
    const label = env.t(`view-history.energy.${key}`);
    return gridDef && key !== "autarky" ? seriesRow(gridDef, label, value) : { label, value };
  };
  const wh = (value: number) => amount(grid && value, "Wh", env.locale);
  return [
    row("gridImport", wh(gridImport)),
    ...(gridDef ? [row("gridExport", wh(gridExport))] : []),
    row("autarky", percent(autarky, env.locale)),
  ];
}

/** Uhrzeit wie auf der Zeitachse des Diagramms */
function timeText(ts: number, env: TextEnv): string {
  const options = { hour: "2-digit", minute: "2-digit", timeZone: env.timezone } as const;
  return new Intl.DateTimeFormat(env.locale, options).format(new Date(ts));
}

/** Wert mit Einheit; ohne Wert „–“ */
function amount(value: number | null, unit: "W" | "Wh", locale: string): string {
  if (value === null) return "–";
  const shown = formatValue(Math.abs(value) < ZERO ? 0 : value, unit, locale);
  return `${shown.number} ${shown.unit}`;
}

/** Zeile einer Reihe mit ihrer Farbe und Linienart */
function seriesRow(def: SeriesDef, label: string, value: string): ReadoutRow {
  return { label, value, color: def.color, mark: def.dash ? "dash" : "line" };
}

function houseRow(def: SeriesDef, value: number | null, env: TextEnv): ReadoutRow {
  if (def.id === "soc") {
    const soc = percent(value === null ? null : value / 100, env.locale);
    return seriesRow(def, env.t("view-history.readout.battery"), soc);
  }
  const directed = value === null ? undefined : DIRECTIONS[def.id];
  if (value === null || !directed) return seriesRow(def, def.label, amount(value, "W", env.locale));
  // Die Richtung steht in der Beschriftung, der Wert daher ohne Vorzeichen
  const key = Math.abs(value) < ZERO ? directed.zero : value > 0 ? directed.plus : directed.minus;
  return seriesRow(def, env.t(`view-history.${key}`), amount(Math.abs(value), "W", env.locale));
}

/** Beschriftung nach Richtung: Netz positiv = Bezug, Batterie positiv = Entladen */
const DIRECTIONS: Record<string, { plus: string; minus: string; zero: string } | undefined> = {
  grid: { plus: "energy.gridImport", minus: "energy.gridExport", zero: "energy.gridImport" },
  battery: {
    plus: "readout.batteryDischarging",
    minus: "readout.batteryCharging",
    zero: "readout.battery",
  },
};

interface DeviceValue {
  def: SeriesDef;
  value: number | null;
}

/**
 * Die größten Verbraucher, der Rest in einer Zeile. Geräte bei 0 fehlen, Geräte ohne Messwert stehen
 * mit „–“ am Ende.
 */
function deviceRows(
  devices: readonly DeviceValue[],
  unit: "W" | "Wh",
  env: TextEnv,
): Pick<Readout, "rows" | "note"> {
  if (devices.every((device) => device.value === null))
    return { rows: [], note: env.t("view-history.readout.noValues") };
  const listed = devices
    .filter((device) => device.value === null || device.value >= ZERO)
    .sort((a, b) => (b.value ?? -1) - (a.value ?? -1));
  if (listed.length === 0) return { rows: [], note: env.t("view-history.readout.idle") };
  const rows = listed
    .slice(0, MAX_ENTRIES)
    .map(({ def, value }) => seriesRow(def, def.label, amount(value, unit, env.locale)));
  const rest = listed.slice(MAX_ENTRIES);
  return { rows: rest.length === 0 ? rows : [...rows, restRow(rest, unit, env)] };
}

/** „3 weitere“ mit der Summe ihrer Werte */
function restRow(rest: readonly DeviceValue[], unit: "W" | "Wh", env: TextEnv): ReadoutRow {
  const known = rest.flatMap(({ value }) => (value === null ? [] : [value]));
  const sum = known.length === 0 ? null : known.reduce((total, value) => total + value, 0);
  const key = rest.length === 1 ? "moreOne" : "more";
  return {
    label: env.t(`view-history.readout.${key}`, { count: rest.length }),
    value: amount(sum, unit, env.locale),
  };
}

/** Balken eines Zeitraums als Index, beide Enden zählen mit */
export interface BucketSpan {
  from: number;
  to: number;
}

/** Höchste Zahl an Zeilen zu Balken (mit Kosten und, bei eingetragener Vergütung, Erlös) */
export function bucketRowCount({ totals }: Pick<EnergyReport, "totals">): number {
  return typeof totals.earnings === "number" ? 7 : 6;
}

/** Tage und Monate sind Kalenderdaten, ohne Zeitzone */
type CalendarEnv = Pick<TextEnv, "t" | "locale">;

/** Energie der Balken von `span.from` bis `span.to` */
export function bucketReadout(span: BucketSpan, report: EnergyReport, env: CalendarEnv): Readout {
  const buckets = report.buckets.slice(span.from, span.to + 1);
  const title = bucketTitle(buckets, report.period, env.locale);
  const totals = addTotals(buckets);
  if (ENERGIES.every((key) => totals[key] === 0))
    return { title, rows: [], note: env.t("view-history.readout.noValues") };
  return { title, rows: bucketRows(totals, report.currency, env) };
}

/** „Sa., 12. Dezember“, „Juni 2026“, „7.–13. Dezember 2026“ bzw. „Juni–August 2026“ */
function bucketTitle(buckets: readonly EnergyBucket[], period: string, locale: string): string {
  const [first, last] = [dateOf(buckets[0]?.label ?? ""), dateOf(buckets.at(-1)?.label ?? "")];
  const month = { month: "long", timeZone: "UTC" } as const;
  if (buckets.length > 1) {
    const day = period === "year" ? {} : ({ day: "numeric" } as const);
    const format = new Intl.DateTimeFormat(locale, { ...month, ...day, year: "numeric" });
    return format.formatRange(first, last);
  }
  const single = period === "year" ? { year: "numeric" } : { weekday: "short", day: "numeric" };
  return new Intl.DateTimeFormat(locale, {
    ...month,
    ...(single as Intl.DateTimeFormatOptions),
  }).format(first);
}

/** `YYYY-MM-DD` bzw. `YYYY-MM` als Datum in UTC */
function dateOf(label: string): Date {
  const [year = 0, month = 1, day = 1] = label.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day));
}

const ENERGIES = [
  ...(["gridImport", "gridExport", "pv", "batteryCharge"] as const),
  ...(["batteryDischarge", "consumption"] as const),
];

/** Summe der Abschnitte; Kosten und Erlös aus den bekannten Werten, `null` ohne jeden Wert */
function addTotals(buckets: readonly EnergyBucket[]): EnergyTotals {
  const sum = (key: (typeof ENERGIES)[number]) =>
    buckets.reduce((total, bucket) => total + bucket[key], 0);
  return {
    ...{ gridImport: sum("gridImport"), gridExport: sum("gridExport"), pv: sum("pv") },
    ...{ batteryCharge: sum("batteryCharge"), batteryDischarge: sum("batteryDischarge") },
    ...{ consumption: sum("consumption"), consumers: {} },
    cost: sumKnown(buckets.map((bucket) => bucket.cost)),
    earnings: sumKnown(buckets.map((bucket) => bucket.earnings ?? null)),
  };
}

function sumKnown(values: readonly (number | null)[]): number | null {
  const known = values.filter((value) => value !== null);
  return known.length === 0 ? null : known.reduce((total, value) => total + value, 0);
}

/** Zeilen in den Farben der Balken, darunter Verbrauch, Autarkie, Kosten (mit Tarif) und Erlös (mit Vergütung) */
function bucketRows(totals: EnergyTotals, currency: string | null, env: CalendarEnv): ReadoutRow[] {
  const { pv, self, consumption } = sharesOf(totals);
  const wh = (value: number) => amount(value, "Wh", env.locale);
  const label = (key: string) => env.t(`view-history.${key}`);
  const plain = (key: string, value: string) => ({ label: label(`energy.${key}`), value });
  const box = (key: string, value: number, color: string): ReadoutRow => ({
    ...{ label: label(key), value: wh(value), color, mark: "box" },
  });
  const cost = totals.cost === null ? [] : [money(totals.cost, currency, env.locale)];
  const earnings = earningsText(totals, currency, env.locale);
  return [
    box("series.pv", pv, "pv"),
    box("energy.self", self, "home"),
    box("energy.gridImport", totals.gridImport, "grid"),
    plain("consumption", wh(consumption)),
    plain("autarky", percent(energyRatios(totals).autarky, env.locale)),
    ...cost.map((value) => plain("cost", value)),
    ...(earnings === null ? [] : [plain("earnings", earnings)]),
  ];
}
