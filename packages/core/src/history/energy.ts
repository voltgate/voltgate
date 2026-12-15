// Energie pro Tag (Stunden), Woche und Monat (Tage) sowie Jahr (Monate) mit Autarkie und
// Eigenverbrauch. Tage kommen aus `energy_day`, die Stunden eines Tages aus den 15-Minuten-Werten.
import type { EnergyBucket, EnergyReport, EnergyTotals, Period } from "@voltgate/sdk/schema";
import type { DayRow, QuarterRow } from "./aggregate.js";
import { GRID_KEY } from "./sample.js";
import { addDays, hourOf, startOfDay, weekday } from "./time.js";

const HOUR_MS = 3_600_000;
const CONSUMER_KEY = /^consumer:(.+)\.power$/;

export interface EnergySource {
  /** Tagesenergie von `fromDay` bis `toDay` (inklusive) */
  days(fromDay: string, toDay: string): DayRow[];
  /** 15-Minuten-Werte im Bereich [from, to) */
  quarters(from: number, to: number): QuarterRow[];
}

export interface EnergyRequest {
  period: Period;
  date: string;
  timezone: string;
  currency: string | null;
}

type EnergyRow = Pick<DayRow, "key" | "importWh" | "exportWh" | "cost">;

export function energyReport(request: EnergyRequest, source: EnergySource): EnergyReport {
  const { period, date, timezone, currency } = request;
  const days = daysOf(period, date);
  const first = days[0] ?? date;
  const last = days[days.length - 1] ?? date;
  const rows = source.days(first, last);
  const buckets =
    period === "day"
      ? hourBuckets(date, timezone, source)
      : period === "year"
        ? monthBuckets(rows, first, timezone)
        : days.map((day) => bucketOf(startOfDay(day, timezone), day, rowsOfDay(rows, day)));
  const totals = totalsOf(rows);
  const from = startOfDay(first, timezone);
  const to = startOfDay(addDays(last, 1), timezone);
  return { period, date, from, to, timezone, currency, buckets, totals, ...ratios(totals) };
}

/** Alle Tage des Zeitraums, in dem `date` liegt (Woche ab Montag) */
export function daysOf(period: Period, date: string): string[] {
  if (period === "day") return [date];
  if (period === "week") return range(addDays(date, -weekday(date)), 7);
  const [year = "", month = ""] = date.split("-");
  const first = period === "month" ? `${year}-${month}-01` : `${year}-01-01`;
  const end = period === "month" ? addMonths(first, 1) : `${Number(year) + 1}-01-01`;
  const days: string[] = [];
  for (let day = first; day < end; day = addDays(day, 1)) days.push(day);
  return days;
}

function range(first: string, count: number): string[] {
  return Array.from({ length: count }, (_, i) => addDays(first, i));
}

function addMonths(day: string, n: number): string {
  const [year = 0, month = 1] = day.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1 + n, 1));
  return date.toISOString().slice(0, 10);
}

/** Stunden des Tages (23 bzw. 25 bei der Zeitumstellung) aus den 15-Minuten-Werten */
function hourBuckets(date: string, timezone: string, source: EnergySource): EnergyBucket[] {
  const from = startOfDay(date, timezone);
  const to = startOfDay(addDays(date, 1), timezone);
  const quarters = source.quarters(from, to);
  const buckets: EnergyBucket[] = [];
  for (let start = from; start < to; start += HOUR_MS) {
    const rows = quarters.filter((q) => q.ts >= start && q.ts < start + HOUR_MS).map(quarterRow);
    buckets.push(bucketOf(start, hourOf(start, timezone), rows));
  }
  return buckets;
}

function quarterRow(row: QuarterRow): EnergyRow {
  const energy = row.energy;
  return {
    key: row.key,
    importWh: Math.max(0, energy),
    exportWh: Math.max(0, -energy),
    cost: null,
  };
}

function monthBuckets(rows: readonly DayRow[], first: string, timezone: string): EnergyBucket[] {
  return Array.from({ length: 12 }, (_, i) => {
    const month = addMonths(first, i).slice(0, 7);
    const ofMonth = rows.filter((row) => row.day.startsWith(month));
    return bucketOf(startOfDay(`${month}-01`, timezone), month, ofMonth);
  });
}

function rowsOfDay(rows: readonly DayRow[], day: string): DayRow[] {
  return rows.filter((row) => row.day === day);
}

function bucketOf(start: number, label: string, rows: readonly EnergyRow[]): EnergyBucket {
  return { start, label, ...totalsOf(rows) };
}

export function totalsOf(rows: readonly EnergyRow[]): EnergyTotals {
  const totals: EnergyTotals = {
    ...{ gridImport: 0, gridExport: 0, pv: 0, batteryCharge: 0, batteryDischarge: 0 },
    ...{ consumption: 0, consumers: {}, cost: null },
  };
  for (const row of rows) addRow(totals, row);
  totals.consumption =
    totals.gridImport -
    totals.gridExport +
    totals.pv +
    totals.batteryDischarge -
    totals.batteryCharge;
  return roundTotals(totals);
}

function addRow(totals: EnergyTotals, row: EnergyRow): void {
  if (row.key === GRID_KEY) {
    totals.gridImport += row.importWh;
    totals.gridExport += row.exportWh;
    if (row.cost !== null) totals.cost = (totals.cost ?? 0) + row.cost;
  } else if (row.key === "pv.power") totals.pv += row.importWh;
  else if (row.key === "battery.power") {
    totals.batteryDischarge += row.importWh;
    totals.batteryCharge += row.exportWh;
  } else {
    const id = CONSUMER_KEY.exec(row.key)?.[1];
    if (id) totals.consumers[id] = (totals.consumers[id] ?? 0) + row.importWh;
  }
}

const round1 = (value: number) => Math.round(value * 10) / 10;

function roundTotals(totals: EnergyTotals): EnergyTotals {
  const consumers = Object.fromEntries(
    Object.entries(totals.consumers).map(([id, wh]) => [id, round1(wh)]),
  );
  return {
    ...{ gridImport: round1(totals.gridImport), gridExport: round1(totals.gridExport) },
    ...{ pv: round1(totals.pv), batteryCharge: round1(totals.batteryCharge) },
    ...{
      batteryDischarge: round1(totals.batteryDischarge),
      consumption: round1(totals.consumption),
    },
    consumers,
    cost: totals.cost === null ? null : Math.round(totals.cost * 10_000) / 10_000,
  };
}

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));

/** Autarkie: Verbrauch ohne Netzbezug; Eigenverbrauch: nicht eingespeister Teil der PV */
export function ratios(totals: EnergyTotals) {
  const { consumption, gridImport, pv, gridExport } = totals;
  return {
    autarky: consumption > 0 ? clamp01(1 - gridImport / consumption) : null,
    selfConsumption: pv > 0 ? clamp01((pv - gridExport) / pv) : null,
  };
}
