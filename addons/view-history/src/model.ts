// Modell der Historie ohne DOM: Reihen des Tagesdiagramms, Balken der Energie, Datum blättern,
// Texte der Sitzungen
import type {
  ConsumerSession,
  EnergyBucket,
  EnergyReport,
  HistorySeries,
  Period,
} from "@voltgate/sdk/schema";

export type Translate = (key: string, params?: Record<string, string | number>) => string;

export const PERIODS: readonly Period[] = ["day", "week", "month", "year"];

/** Reihe des Tagesdiagramms: Schlüssel der Historie, Name und Farb-Token */
export interface SeriesDef {
  key: string;
  label: string;
  color: string;
}

/** Anlage zuerst, dann die Verbraucher (aus der Liste der Verbraucher) */
export function seriesDefs(t: Translate, consumers: readonly { id: string; name: string }[]) {
  const site: SeriesDef[] = [
    { key: "pv.power", label: t("view-history.series.pv"), color: "pv" },
    { key: "grid.power", label: t("view-history.series.grid"), color: "grid" },
    { key: "battery.power", label: t("view-history.series.battery"), color: "battery" },
    { key: "home.power", label: t("view-history.series.home"), color: "home" },
  ];
  const own = consumers.map((c) => ({
    key: `consumer:${c.id}.power`,
    label: c.name,
    color: "consumer",
  }));
  return [...site, ...own];
}

/** Standardmäßig sichtbar: PV, Netz, Batterie und Haus */
export const DEFAULT_VISIBLE = ["pv.power", "grid.power", "battery.power", "home.power"];

export interface ChartData {
  timestamps: number[];
  series: { label: string; color: string; values: (number | null)[] }[];
}

/** Gemeinsame Zeitachse aller Reihen; fehlende Werte sind `null` (Lücke) */
export function chartData(result: HistorySeries, defs: readonly SeriesDef[]): ChartData {
  const timestamps = [...new Set(result.series.flatMap((s) => s.points.map((p) => p.ts)))].sort(
    (a, b) => a - b,
  );
  const series = result.series.map((each) => {
    const def = defs.find((d) => d.key === each.key);
    const byTs = new Map(each.points.map((p) => [p.ts, p.avg]));
    const values = timestamps.map((ts) => byTs.get(ts) ?? null);
    return { label: def?.label ?? each.key, color: def?.color ?? "primary", values };
  });
  return { timestamps, series };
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

/** Dauer in Sekunden als `h:mm` */
export function duration(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, "0")}`;
}

/** Beginn als Datum und Uhrzeit in der Sprache der Seite (Zeitzone des Browsers) */
export function startText(session: ConsumerSession, locale: string): string {
  return new Intl.DateTimeFormat(locale, { dateStyle: "short", timeStyle: "short" }).format(
    new Date(session.start),
  );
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
