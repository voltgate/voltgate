// Tage zu importierten Viertelstunden und ihre Energie, um angefangene Tage zu vervollständigen
import type { DayRow, QuarterRow } from "./aggregate.js";
import { dayOf, endOfDay, startOfDay } from "./time.js";

/** Tag einer Messreihe mit seinen Grenzen [ms] */
interface DayRange {
  key: string;
  day: string;
  from: number;
  to: number;
}

/** Tage, in denen die Viertelstunden liegen, je Messreihe einmal (in der Zeitzone `tz`) */
export function daysTouched(rows: readonly QuarterRow[], tz: string): DayRange[] {
  const ranges = new Map<string, DayRange>();
  let current: DayRange | undefined;
  for (const { key, ts } of rows) {
    // Blöcke kommen sortiert: Die Zeitzone ist nur beim Wechsel des Tags nötig
    if (current?.key === key && ts >= current.from && ts < current.to) continue;
    const day = dayOf(ts, tz);
    current = { key, day, from: startOfDay(day, tz), to: endOfDay(ts, tz) };
    ranges.set(`${day} ${key}`, current);
  }
  return [...ranges.values()];
}

/** Bezug und Abgabe aus den Netto-Energien der Viertelstunden [Wh] */
export function energyOf(rows: readonly QuarterRow[]): Pick<DayRow, "importWh" | "exportWh"> {
  return {
    importWh: rows.reduce((sum, row) => sum + Math.max(0, row.energy), 0),
    exportWh: rows.reduce((sum, row) => sum + Math.max(0, -row.energy), 0),
  };
}
