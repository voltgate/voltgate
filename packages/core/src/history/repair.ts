// Reparatur der Tagesenergie (Migration 003 von history.db): Bis 0.14 begann der Tageswert nach
// jedem Neustart bei 0 und ersetzte den gespeicherten. Ergeben die 15-Minuten-Werte eines Tags mehr
// Bezug bzw. Abgabe als `energy_day`, gilt der größere Wert. Die Kosten wachsen im selben Verhältnis
// wie der Bezug (die Preise der verlorenen Zeit sind nicht gespeichert).
import type { Database } from "../db/database.js";
import type { MigrationNote } from "../db/migrate.js";
import { addDays, startOfDay } from "./time.js";

/** Kleinere Abweichungen sind Rundung bzw. Nulldurchgänge innerhalb einer Viertelstunde */
export const REPAIR_TOLERANCE_WH = 1;

interface DayEnergy {
  key: string;
  day: string;
  importWh: number;
  exportWh: number;
  cost: number | null;
}

type Energy = Pick<DayEnergy, "importWh" | "exportWh">;

const QUARTER_SUMS = `SELECT
  COALESCE(SUM(MAX(energy_wh, 0)), 0) AS import_wh,
  COALESCE(SUM(MAX(-energy_wh, 0)), 0) AS export_wh
  FROM series_15m WHERE key = ? AND ts >= ? AND ts < ?`;

/** Korrigiert alle Tage, denen gegenüber ihren Viertelstunden Energie fehlt (in der Zeitzone `tz`) */
export function repairEnergyDays(db: Database, tz: string): MigrationNote[] {
  const sums = db.prepare(QUARTER_SUMS);
  const update = db.prepare(
    "UPDATE energy_day SET import_wh = ?, export_wh = ?, cost = ? WHERE key = ? AND day = ?",
  );
  const repairedDays = new Set<string>();
  for (const row of storedDays(db)) {
    const range = [startOfDay(row.day, tz), startOfDay(addDays(row.day, 1), tz)];
    const quarters = sums.get(row.key, ...range) as Record<string, number>;
    const fixed = repaired(row, {
      importWh: quarters.import_wh ?? 0,
      exportWh: quarters.export_wh ?? 0,
    });
    if (!fixed) continue;
    update.run(fixed.importWh, fixed.exportWh, fixed.cost, row.key, row.day);
    repairedDays.add(row.day);
  }
  return noteOf([...repairedDays].sort());
}

function storedDays(db: Database): DayEnergy[] {
  const rows = db.prepare("SELECT key, day, import_wh, export_wh, cost FROM energy_day").all();
  return rows.map((row) => ({
    ...{ key: String(row.key), day: String(row.day) },
    ...{ importWh: Number(row.import_wh), exportWh: Number(row.export_wh) },
    cost: row.cost === null ? null : Number(row.cost),
  }));
}

/** Neuer Stand eines Tags oder `undefined`, wenn den gespeicherten Werten nichts fehlt */
export function repaired(stored: DayEnergy, quarters: Energy): DayEnergy | undefined {
  const missing =
    quarters.importWh > stored.importWh + REPAIR_TOLERANCE_WH ||
    quarters.exportWh > stored.exportWh + REPAIR_TOLERANCE_WH;
  if (!missing) return undefined;
  const importWh = Math.max(stored.importWh, quarters.importWh);
  const exportWh = Math.max(stored.exportWh, quarters.exportWh);
  const scale = stored.importWh > 0 ? importWh / stored.importWh : 1;
  const cost = stored.cost === null ? null : stored.cost * scale;
  return { ...stored, importWh, exportWh, cost };
}

function noteOf(days: string[]): MigrationNote[] {
  if (days.length === 0) return [];
  const fields = { days: days.length, from: days[0] ?? "", to: days.at(-1) ?? "" };
  return [{ level: "info", msg: "history energy days repaired", fields }];
}
