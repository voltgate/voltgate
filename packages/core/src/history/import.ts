// RPC `history.import`: fremde Historie (z. B. aus evcc) in history.db übernehmen. Ein Block läuft in
// einer Transaktion; vorhandene Intervalle, Tage und Sitzungen bleiben unverändert (INSERT OR IGNORE).
import { HttpError } from "@voltgate/sdk/internal";
import type {
  ConsumerStatus,
  HistoryImport,
  HistoryImportResult,
  ImportDay,
  ImportQuarter,
  ImportSession,
} from "@voltgate/sdk/schema";
import { transaction, type Database } from "../db/database.js";

/** Stunden pro Viertelstunde: Mittelwert [W] = Energie [Wh] × 4 */
const QUARTERS_PER_HOUR = 4;

type Consumers = ReadonlyMap<string, Pick<ConsumerStatus, "name" | "kind">>;

/** Schreibt einen Block; Sitzungen nur für bekannte Verbraucher, ihre Id mit `<addon>:` davor */
export function importHistory(
  db: Database,
  addon: string,
  batch: HistoryImport,
  consumers: Consumers,
): HistoryImportResult {
  assertSessions(batch.sessions ?? [], consumers);
  return transaction(db, () => {
    const quarters = count(batch.quarters, quarterInserter(db));
    const days = count(batch.days, dayInserter(db));
    const sessions = count(batch.sessions, sessionInserter(db, addon, consumers));
    return {
      written: { quarters: quarters.written, days: days.written, sessions: sessions.written },
      skipped: { quarters: quarters.skipped, days: days.skipped, sessions: sessions.skipped },
    };
  });
}

function assertSessions(sessions: readonly ImportSession[], consumers: Consumers): void {
  const unknown = [...new Set(sessions.map((s) => s.consumer))].filter((id) => !consumers.has(id));
  if (unknown.length > 0)
    throw new HttpError(400, "unknown-consumer", `Unknown consumer: ${unknown.join(", ")}`, {
      consumers: unknown,
    });
  const reversed = sessions.find((s) => s.end < s.start);
  if (reversed)
    throw new HttpError(400, "invalid-session", `Session ${reversed.id} ends before it starts`);
}

/** Zählt geschriebene und übersprungene Zeilen (`changes` 0 = schon vorhanden) */
function count<T>(rows: readonly T[] = [], insert: (row: T) => boolean) {
  const written = rows.filter((row) => insert(row)).length;
  return { written, skipped: rows.length - written };
}

function quarterInserter(db: Database) {
  const statement = db.prepare(
    "INSERT OR IGNORE INTO series_15m (key, ts, avg, energy_wh) VALUES (?, ?, ?, ?)",
  );
  return (row: ImportQuarter) =>
    Number(statement.run(row.key, row.ts, row.energy * QUARTERS_PER_HOUR, row.energy).changes) > 0;
}

function dayInserter(db: Database) {
  const statement = db.prepare(
    "INSERT OR IGNORE INTO energy_day (key, day, import_wh, export_wh, cost) VALUES (?, ?, ?, ?, ?)",
  );
  return (row: ImportDay) =>
    Number(statement.run(row.key, row.day, row.importWh, row.exportWh, row.cost ?? null).changes) >
    0;
}

function sessionInserter(db: Database, addon: string, consumers: Consumers) {
  const statement = db.prepare(
    `INSERT OR IGNORE INTO consumer_sessions
      (id, consumer, name, kind, start_ts, end_ts, energy_wh, solar_wh, cost, updated)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  return (row: ImportSession) => {
    const { name, kind } = consumers.get(row.consumer) ?? { name: row.consumer, kind: "switch" };
    const solar = Math.min(row.solar, row.energy);
    const values = [`${addon}:${row.id}`, row.consumer, name, kind, row.start, row.end] as const;
    return Number(statement.run(...values, row.energy, solar, row.cost, row.end).changes) > 0;
  };
}
