// Modell der Historie ohne DOM: Reihen des Tagesdiagramms, Balken der Energie, Datum blättern,
// Texte und Filter der Sitzungen, Links zum CSV, Verbrauch nach Raum
import type {
  Asset,
  ConsumerSession,
  EnergyBucket,
  EnergyReport,
  EnergyTotals,
  HistorySeries,
  Period,
  Room,
} from "@voltgate/sdk/schema";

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

/** Standardmäßig sichtbar: PV, Verbrauch und Ladestand */
export const DEFAULT_VISIBLE = ["pv", "consumption", "soc"];

/** Reihen der Anlage ohne Namen; Verbrauch = Netz + PV + Batterie wie in der Energie-Rechnung */
const SITE_SERIES: Omit<SeriesDef, "label">[] = [
  { id: "pv", color: "pv", keys: [PV], fill: true },
  { id: "consumption", color: "home", keys: [GRID, PV, BATTERY] },
  { id: "soc", color: "battery", keys: [SOC], axis: "percent", dash: [5, 4] },
  { id: "grid", color: "grid", keys: [GRID] },
  { id: "battery", color: "battery", keys: [BATTERY] },
];

/** Reihen nach dem Entwurf: PV, Verbrauch, Batterie %, dann Netz, Batterie kW und je Verbraucher */
export function seriesDefs(
  t: Translate,
  consumers: readonly { id: string; name: string }[],
): SeriesDef[] {
  const site = SITE_SERIES.map((def) => ({ ...def, label: t(`view-history.series.${def.id}`) }));
  const own = consumers.map((c) => ({
    id: `consumer:${c.id}`,
    label: c.name,
    color: "consumer",
    keys: [`consumer:${c.id}.power`],
  }));
  return [...site, ...own];
}

/** Reihe ein- bzw. ausblenden */
export function toggleSeries(visible: readonly string[], id: string): string[] {
  return visible.includes(id) ? visible.filter((each) => each !== id) : [...visible, id];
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

/** Gemeinsame Zeitachse aller Reihen; ohne ersten Schlüssel ist der Wert `null` (Lücke) */
export function chartData(result: HistorySeries, defs: readonly SeriesDef[]): ChartData {
  const timestamps = [...new Set(result.series.flatMap((s) => s.points.map((p) => p.ts)))].sort(
    (a, b) => a - b,
  );
  const byKey = new Map(
    result.series.map((s) => [s.key, new Map(s.points.map((p) => [p.ts, p.avg]))]),
  );
  const series = defs.map(({ id: _id, keys, ...style }) => ({
    ...style,
    values: timestamps.map((ts) => sumAt(keys, ts, byKey)),
  }));
  return { timestamps, series };
}

/** Summe der Schlüssel; fehlt der erste (z. B. Netz beim Verbrauch), ist es eine Lücke */
function sumAt(
  keys: readonly string[],
  ts: number,
  byKey: ReadonlyMap<string, ReadonlyMap<number, number | null>>,
): number | null {
  const [first, ...rest] = keys.map((key) => byKey.get(key)?.get(ts) ?? null);
  if (first === null || first === undefined) return null;
  return rest.reduce<number>((total, value) => total + (value ?? 0), first);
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
  const consumption = Math.max(0, bucket.consumption);
  const grid = Math.min(consumption, bucket.gridImport);
  return {
    label: bucketLabel(bucket.label, period, locale, t),
    ...{ pv: Math.max(0, bucket.pv), self: consumption - grid, grid, consumption },
  };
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

/** Höchstens so viele Räume, der Rest geht in „Übrige“ */
export const MAX_ROOMS = 6;

export interface RoomEnergy {
  /** Räume mit Verbrauchern, absteigend nach Energie [Wh] */
  rooms: { id: string; name: string; wh: number }[];
  /** Verbrauch minus Summe der gezeigten Räume [Wh], mindestens 0 */
  rest: number;
}

/**
 * Verbrauch nach Raum aus der Energie je Verbraucher (`totals.consumers`, Schlüssel = Geräte-ID) und
 * den Räumen der Geräte; `null`, solange kein Verbraucher in einem Raum steht
 */
export function roomEnergy(
  totals: EnergyTotals,
  assets: readonly Pick<Asset, "id" | "room">[],
  rooms: readonly Pick<Room, "id" | "name">[],
): RoomEnergy | null {
  const byRoom = new Map<string, number>();
  for (const [id, wh] of Object.entries(totals.consumers)) {
    const room = assets.find((asset) => asset.id === id)?.room;
    if (room) byRoom.set(room, (byRoom.get(room) ?? 0) + wh);
  }
  const listed = rooms
    .filter((room) => byRoom.has(room.id))
    .map((room) => ({ id: room.id, name: room.name, wh: byRoom.get(room.id) ?? 0 }))
    .sort((a, b) => b.wh - a.wh || a.name.localeCompare(b.name))
    .slice(0, MAX_ROOMS);
  if (listed.length === 0) return null;
  const shown = listed.reduce((sum, room) => sum + room.wh, 0);
  return { rooms: listed, rest: Math.max(0, totals.consumption - shown) };
}
