// Modell der Historie ohne DOM: Reihen des Tagesdiagramms, Balken der Energie, Datum blättern,
// Texte und Filter der Sitzungen, Links zum CSV, Verbrauch nach Raum
import type {
  Asset,
  ConsumerSession,
  EnergyBucket,
  EnergyReport,
  EnergyTotals,
  Period,
  Room,
} from "@voltgate/sdk/schema";
import { sumOf, type DaySamples } from "./samples.js";

export type Translate = (key: string, params?: Record<string, string | number>) => string;

export const PERIODS: readonly Period[] = ["day", "week", "month", "year"];

/** Reihe des Tagesdiagramms: Schlüssel der Historie (summiert), Name, Farb-Token und Darstellung */
export interface SeriesDef {
  id: string;
  label: string;
  color: string;
  keys: readonly string[];
  axis?: "value" | "percent";
  dash?: number[];
  fill?: boolean;
}

const GRID = "grid.power";
const PV = "pv.power";
const BATTERY = "battery.power";
const SOC = "battery.soc";

/** Ansicht der Seite: das Haus als Ganzes oder seine Geräte einzeln */
export type Scope = "house" | "devices";
export const SCOPES: readonly Scope[] = ["house", "devices"];

/** Beim Haus standardmäßig sichtbar: PV, Verbrauch und Ladestand */
export const DEFAULT_VISIBLE = ["pv", "consumption", "soc"];

/**
 * Netz, PV und Batterie ergeben den Verbrauch (ohne Netzwert eine Lücke). Die Karte eines Zeitraums
 * braucht sie beim Haus auch ohne ihre Chips.
 */
export const READOUT_KEYS: readonly string[] = [GRID, PV, BATTERY];

/** Reihen der Anlage ohne Namen; Verbrauch = Netz + PV + Batterie wie in der Energie-Rechnung */
const SITE_SERIES: Omit<SeriesDef, "label">[] = [
  { id: "pv", color: "pv", keys: [PV], fill: true },
  { id: "consumption", color: "home", keys: READOUT_KEYS },
  { id: "soc", color: "battery", keys: [SOC], axis: "percent", dash: [5, 4] },
  { id: "grid", color: "grid", keys: [GRID] },
  { id: "battery", color: "battery", keys: [BATTERY] },
];

/** Farb-Tokens der Geräte-Reihen, der Reihe nach; danach wieder von vorn */
export const DEVICE_COLORS = ["consumer", "home", "battery", "pv", "danger", "grid"] as const;

/**
 * Reihen der Ansicht: beim Haus PV, Verbrauch, Batterie %, Netz und Batterie kW; bei den Geräten
 * eine Reihe je Verbraucher
 */
export function seriesDefs(
  t: Translate,
  consumers: readonly { id: string; name: string }[],
  scope: Scope = "house",
): SeriesDef[] {
  if (scope === "house")
    return SITE_SERIES.map((def) => ({ ...def, label: t(`view-history.series.${def.id}`) }));
  return consumers.map((c, index) => ({
    id: `consumer:${c.id}`,
    label: c.name,
    color: DEVICE_COLORS[index % DEVICE_COLORS.length] ?? "consumer",
    keys: [`consumer:${c.id}.power`],
  }));
}

/** Standardmäßig sichtbar: beim Haus PV, Verbrauch und Ladestand, bei den Geräten alle */
export function defaultVisible(scope: Scope, defs: readonly SeriesDef[]): string[] {
  return scope === "house" ? [...DEFAULT_VISIBLE] : defs.map((def) => def.id);
}

/** Ids der sichtbaren Reihen: eigene Auswahl (`choice`), sonst der Standard der Ansicht */
export function visibleSeries(
  scope: Scope,
  defs: readonly SeriesDef[],
  choice: Readonly<Record<string, boolean>>,
): string[] {
  const standard = defaultVisible(scope, defs);
  return defs.map((def) => def.id).filter((id) => choice[id] ?? standard.includes(id));
}

/** Ausgeblendete Reihe im Menü; Energie des Tages [Wh], `null` ohne Wert (z. B. Ladestand) */
export interface HiddenSeries {
  id: string;
  label: string;
  color: string;
  wh: number | null;
}

/** Ausgeblendete Reihen absteigend nach Energie, gleiche in der Reihenfolge der Ansicht, ohne Wert zuletzt */
export function hiddenSeries(
  defs: readonly SeriesDef[],
  visible: readonly string[],
  totals: EnergyTotals,
): HiddenSeries[] {
  return defs
    .filter((def) => !visible.includes(def.id))
    .map(({ id, label, color }) => ({ id, label, color, wh: seriesEnergy(id, totals) }))
    .sort((a, b) => (b.wh ?? -1) - (a.wh ?? -1));
}

/** Energie einer Reihe: Netz = Bezug, Batterie = Entladung (wie die positive Seite der Kurve) */
function seriesEnergy(id: string, totals: EnergyTotals): number | null {
  const house: Record<string, number | null> = {
    ...{ pv: totals.pv, consumption: totals.consumption, soc: null },
    ...{ grid: totals.gridImport, battery: totals.batteryDischarge },
  };
  if (id in house) return house[id] ?? null;
  return totals.consumers[id.replace("consumer:", "")] ?? null;
}

/** Schlüssel, die für die sichtbaren Reihen geladen werden müssen (ohne Doppelte) */
export function keysOf(defs: readonly SeriesDef[], visible: readonly string[]): string[] {
  const shown = defs.filter((def) => visible.includes(def.id));
  return [...new Set(shown.flatMap((def) => def.keys))];
}

/** Alle Reihen des Tages für den CSV-Export */
export function csvKeys(consumers: readonly { id: string }[]): string[] {
  return [PV, GRID, BATTERY, SOC, "home.power", ...consumers.map((c) => `consumer:${c.id}.power`)];
}

/** Link auf das CSV des ganzen Tages (Minutenwerte) */
export function dayCsvUrl(range: { from: number; to: number }, keys: readonly string[]): string {
  const params = new URLSearchParams({
    key: keys.join(","),
    ...{ from: String(range.from), to: String(range.to), resolution: "1m" },
  });
  return `/api/v1/history/series.csv?${params.toString()}`;
}

export interface ChartSeriesData {
  label: string;
  color: string;
  values: (number | null)[];
  axis?: "value" | "percent";
  dash?: number[];
  fill?: boolean;
}

export interface ChartData {
  timestamps: number[];
  series: ChartSeriesData[];
}

/** Kurven der Reihen; ohne ersten Schlüssel ist der Wert `null` (Lücke) */
export function chartData(samples: DaySamples, defs: readonly SeriesDef[]): ChartData {
  const series = defs.map(({ id: _id, keys, ...style }) => ({
    ...style,
    values: sumOf(samples, keys),
  }));
  return { timestamps: samples.timestamps, series };
}

/** Balken eines Abschnitts in Wh; Verbrauch = Eigenversorgung + Netzbezug */
export interface Bar {
  label: string;
  pv: number;
  self: number;
  grid: number;
  consumption: number;
}

export function barsOf(report: EnergyReport, t: Translate, locale: string) {
  const bars = report.buckets.map((bucket) => barOf(bucket, report.period, locale, t));
  const max = Math.max(1, ...bars.map((bar) => Math.max(bar.pv, bar.consumption)));
  return { bars, max };
}

function barOf(bucket: EnergyBucket, period: string, locale: string, t: Translate): Bar {
  return { label: bucketLabel(bucket.label, period, locale, t), ...sharesOf(bucket) };
}

/** Verbrauch, aufgeteilt in Eigenversorgung und den Teil aus dem Netz */
export function sharesOf(totals: EnergyTotals): Omit<Bar, "label"> {
  const consumption = Math.max(0, totals.consumption);
  const grid = Math.min(consumption, totals.gridImport);
  return { pv: Math.max(0, totals.pv), self: consumption - grid, grid, consumption };
}

/** Anzahl der Abschnitte (`YYYY-MM-DD` bzw. `YYYY-MM`), die nicht nach `today` beginnen */
export function selectableBuckets(
  buckets: readonly Pick<EnergyBucket, "label">[],
  today: string | null,
): number {
  if (today === null) return buckets.length;
  return buckets.filter(({ label }) => label <= today.slice(0, label.length)).length;
}

/** Stunde `HH`, Tag als Wochentag bzw. Tag des Monats, Monat als Kurzname */
export function bucketLabel(label: string, period: string, locale: string, t: Translate): string {
  if (period === "day") return t("view-history.hour", { hour: label });
  const [year = 0, month = 1, day = 1] = label.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  const options: Intl.DateTimeFormatOptions =
    period === "week"
      ? { weekday: "short" }
      : period === "month"
        ? { day: "numeric" }
        : { month: "short" };
  return new Intl.DateTimeFormat(locale, { ...options, timeZone: "UTC" }).format(date);
}

/** Datum um `n` Zeiträume verschieben (Kalender, ohne Zeitzone) */
export function shiftDate(date: string, period: Period, n: number): string {
  const [year = 0, month = 1, day = 1] = date.split("-").map(Number);
  const shifted =
    period === "day"
      ? new Date(Date.UTC(year, month - 1, day + n))
      : period === "week"
        ? new Date(Date.UTC(year, month - 1, day + 7 * n))
        : period === "month"
          ? new Date(Date.UTC(year, month - 1 + n, 1))
          : new Date(Date.UTC(year + n, 0, 1));
  return shifted.toISOString().slice(0, 10);
}

/** Erster Tag des Zeitraums, in dem `date` liegt (Woche ab Montag) */
export function periodStart(date: string, period: Period): string {
  const [year = 0, month = 1, day = 1] = date.split("-").map(Number);
  if (period === "year") return `${year}-01-01`;
  if (period === "month") return `${date.slice(0, 7)}-01`;
  if (period === "day") return date;
  const value = new Date(Date.UTC(year, month - 1, day));
  const monday = (value.getUTCDay() + 6) % 7;
  return shiftDate(date, "day", -monday);
}

/** Weiterblättern nur, solange der nächste Zeitraum nicht nach `today` beginnt */
export function canGoForward(date: string, period: Period, today: string | null): boolean {
  if (today === null) return false;
  return periodStart(shiftDate(date, period, 1), period) <= today;
}

/** Überschrift des Zeitraums, z. B. „Mo., 1. Juni 2026“ oder „Juni 2026“ */
export function periodTitle(date: string, period: Period, locale: string): string {
  const [year = 0, month = 1, day = 1] = date.split("-").map(Number);
  const value = new Date(Date.UTC(year, month - 1, day));
  const options: Intl.DateTimeFormatOptions =
    period === "year"
      ? { year: "numeric" }
      : period === "month"
        ? { month: "long", year: "numeric" }
        : { weekday: "short", day: "numeric", month: "long", year: "numeric" };
  return new Intl.DateTimeFormat(locale, { ...options, timeZone: "UTC" }).format(value);
}

/** Anteil 0–1 als ganze Prozent oder „–“ */
export function percent(value: number | null, locale: string): string {
  if (value === null) return "–";
  return new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 0 }).format(
    value,
  );
}

/** Betrag in der Währung des Tarifs; ohne Währung als Zahl */
export function money(value: number | null, currency: string | null, locale: string): string {
  if (value === null) return "–";
  const options: Intl.NumberFormatOptions = currency
    ? { style: "currency", currency }
    : { minimumFractionDigits: 2, maximumFractionDigits: 2 };
  return new Intl.NumberFormat(locale, options).format(value);
}

/** Erlös der Einspeisung, ohne Tarif in Euro; `null` ohne Vergütung (auch von einem älteren Core) */
export function earningsText(
  { earnings = null }: Pick<EnergyTotals, "earnings">,
  currency: string | null,
  locale: string,
): string | null {
  return earnings === null ? null : money(earnings, currency ?? "EUR", locale);
}

/** Dauer als „4 h 15 min“ bzw. „25 min“ */
export function duration(seconds: number, t: Translate): string {
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);
  const rest = String(minutes % 60).padStart(hours > 0 ? 2 : 1, "0");
  return hours > 0
    ? t("view-history.duration.hours", { hours, minutes: rest })
    : t("view-history.duration.minutes", { minutes: rest });
}

/** Beginn in der Zeitzone der Anlage: beim Tag nur die Uhrzeit, sonst Datum und Uhrzeit */
export function startText(
  session: ConsumerSession,
  period: string,
  env: { locale: string; timezone: string },
): string {
  const options: Intl.DateTimeFormatOptions =
    period === "day" ? { timeStyle: "short" } : { dateStyle: "short", timeStyle: "short" };
  return new Intl.DateTimeFormat(env.locale, { ...options, timeZone: env.timezone }).format(
    new Date(session.start),
  );
}

/** Filter der Sitzungen: „Alle“ (leer) und je geregeltem Verbraucher */
export function sessionFilters(
  consumers: readonly { id: string; name: string; kind: string }[],
  all: string,
): { value: string; label: string }[] {
  const controlled = consumers.filter((c) => c.kind !== "meter");
  return [{ value: "", label: all }, ...controlled.map((c) => ({ value: c.id, label: c.name }))];
}

/** Abfrage der Sitzungsliste bzw. des CSV mit den Filtern */
export function sessionQuery(consumer: string, from: number | null, to: number | null): string {
  const params = new URLSearchParams();
  if (consumer) params.set("consumer", consumer);
  if (from !== null) params.set("from", String(from));
  if (to !== null) params.set("to", String(to));
  const query = params.toString();
  return query ? `?${query}` : "";
}

/** Höchstens so viele Räume bzw. Geräte, der Rest geht in „Übrige“ */
export const MAX_ENTRIES = 6;

export interface EnergyEntry {
  id: string;
  name: string;
  /** Energie [Wh] */
  wh: number;
}

export interface EnergyShare {
  /** Räume bzw. Geräte, absteigend nach Energie */
  entries: EnergyEntry[];
  /** Verbrauch minus Summe der gezeigten Einträge [Wh], mindestens 0 */
  rest: number;
}

/** Die größten Einträge und der Rest des Verbrauchs; `null` ohne Einträge */
function shareOf(entries: EnergyEntry[], consumption: number): EnergyShare | null {
  const listed = entries
    .sort((a, b) => b.wh - a.wh || a.name.localeCompare(b.name))
    .slice(0, MAX_ENTRIES);
  if (listed.length === 0) return null;
  const shown = listed.reduce((sum, entry) => sum + entry.wh, 0);
  return { entries: listed, rest: Math.max(0, consumption - shown) };
}

/**
 * Verbrauch nach Raum aus der Energie je Verbraucher (`totals.consumers`, Schlüssel = Geräte-ID) und
 * den Räumen der Geräte; `null`, solange kein Verbraucher in einem Raum steht
 */
export function roomEnergy(
  totals: EnergyTotals,
  assets: readonly Pick<Asset, "id" | "room">[],
  rooms: readonly Pick<Room, "id" | "name">[],
): EnergyShare | null {
  const byRoom = new Map<string, number>();
  for (const [id, wh] of Object.entries(totals.consumers)) {
    const room = assets.find((asset) => asset.id === id)?.room;
    if (room) byRoom.set(room, (byRoom.get(room) ?? 0) + wh);
  }
  const entries = rooms
    .filter((room) => byRoom.has(room.id))
    .map((room) => ({ id: room.id, name: room.name, wh: byRoom.get(room.id) ?? 0 }));
  return shareOf(entries, totals.consumption);
}

/**
 * Verbrauch nach Gerät aus der Energie je Verbraucher und den Namen der Geräte (ohne bekanntes
 * Gerät die ID); `null`, solange kein Verbraucher Energie gemeldet hat
 */
export function deviceEnergy(
  totals: EnergyTotals,
  assets: readonly Pick<Asset, "id" | "name">[],
): EnergyShare | null {
  const entries = Object.entries(totals.consumers).map(([id, wh]) => ({
    id,
    name: assets.find((asset) => asset.id === id)?.name ?? id,
    wh,
  }));
  return shareOf(entries, totals.consumption);
}
