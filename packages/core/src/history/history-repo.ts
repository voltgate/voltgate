// Zugriff auf history.db: Messreihen und Tagesenergie (Upsert), Sitzungen, Aufbewahrung
import type { SessionQuery } from "@voltgate/sdk/schema";
import { transaction, type Database } from "../db/database.js";
import type { AggregateRows, DayRow, MinuteRow, QuarterRow, StoredRows } from "./aggregate.js";
import type { SessionRecord } from "./sessions.js";

type Row = Record<string, unknown>;

const num = (value: unknown) => Number(value);
const numOrNull = (value: unknown) =>
  value === null || value === undefined ? null : Number(value);

/** Tabelle, Spalten und Platzhalter hinter `INSERT OR REPLACE|IGNORE INTO` */
const QUARTER_INTO = "series_15m (key, ts, avg, energy_wh) VALUES (?, ?, ?, ?)";
const DAY_INTO = "energy_day (key, day, import_wh, export_wh, cost) VALUES (?, ?, ?, ?, ?)";
const SESSION_INTO = `consumer_sessions
  (id, consumer, name, kind, start_ts, end_ts, energy_wh, solar_wh, cost, updated)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;

/** Fremde Historie aus `history.import` */
export interface ImportRows {
  quarters: readonly QuarterRow[];
  days: readonly DayRow[];
  sessions: readonly SessionRecord[];
}

function placeholders(count: number): string {
  return Array.from({ length: count }, () => "?").join(", ");
}

export class HistoryRepo implements StoredRows {
  constructor(private readonly db: Database) {}

  /** Zeilen schreiben; vorhandene Intervalle werden ersetzt (offene Intervalle wachsen) */
  write(rows: AggregateRows, sessions: readonly SessionRecord[]): number {
    const minute = this.db.prepare(
      "INSERT OR REPLACE INTO series_1m (key, ts, avg, min, max) VALUES (?, ?, ?, ?, ?)",
    );
    for (const r of rows.minutes) minute.run(r.key, r.ts, r.avg, r.min, r.max);
    const quarter = this.db.prepare(`INSERT OR REPLACE INTO ${QUARTER_INTO}`);
    for (const r of rows.quarters) quarter.run(...quarterValues(r));
    const day = this.db.prepare(`INSERT OR REPLACE INTO ${DAY_INTO}`);
    for (const r of rows.days) day.run(...dayValues(r));
    this.writeSessions(sessions);
    return rows.minutes.length + rows.quarters.length + rows.days.length + sessions.length;
  }

  /**
   * Fremde Historie in einer Transaktion; vorhandene Intervalle, Tage und Sitzungen bleiben
   * (INSERT OR IGNORE). Liefert je Art die Zahl der neuen Zeilen.
   */
  importRows(rows: ImportRows): { quarters: number; days: number; sessions: number } {
    return transaction(this.db, () => ({
      quarters: this.insertNew(QUARTER_INTO, rows.quarters.map(quarterValues)),
      days: this.insertNew(DAY_INTO, rows.days.map(dayValues)),
      sessions: this.insertNew(SESSION_INTO, rows.sessions.map(sessionValues)),
    }));
  }

  minutes(keys: readonly string[], from: number, to: number): MinuteRow[] {
    return this.select("series_1m", from, to, keys).map((row) => ({
      ...{ key: String(row.key), ts: num(row.ts), avg: num(row.avg) },
      ...{ min: num(row.min), max: num(row.max) },
    }));
  }

  /** 15-Minuten-Werte im Bereich [from, to); ohne `keys` alle Schlüssel */
  quarters(from: number, to: number, keys?: readonly string[]): QuarterRow[] {
    return this.select("series_15m", from, to, keys).map((row) => ({
      ...{ key: String(row.key), ts: num(row.ts), avg: num(row.avg) },
      energy: num(row.energy_wh),
    }));
  }

  /** Tagesenergie von `fromDay` bis `toDay` (inklusive); ohne `keys` alle Schlüssel */
  days(fromDay: string, toDay: string, keys?: readonly string[]): DayRow[] {
    const filter = keys ? ` AND key IN (${placeholders(keys.length)})` : "";
    const sql = `SELECT * FROM energy_day WHERE day >= ? AND day <= ?${filter} ORDER BY day`;
    const rows = this.db.prepare(sql).all(fromDay, toDay, ...(keys ?? [])) as Row[];
    return rows.map((row) => ({
      ...{ key: String(row.key), day: String(row.day) },
      ...{ importWh: num(row.import_wh), exportWh: num(row.export_wh), cost: numOrNull(row.cost) },
    }));
  }

  /** Gespeicherte Zeilen eines Schlüssels für das Weiterzählen nach einem Neustart (`StoredRows`) */
  minuteAt(key: string, ts: number): MinuteRow | undefined {
    return this.minutes([key], ts, ts + 1)[0];
  }

  quarterAt(key: string, ts: number): QuarterRow | undefined {
    return this.quarters(ts, ts + 1, [key])[0];
  }

  dayAt(key: string, day: string): DayRow | undefined {
    return this.days(day, day, [key])[0];
  }

  sessions(query: SessionQuery): SessionRecord[] {
    const filters: [string, string | number | undefined][] = [
      ["consumer = ?", query.consumer],
      ["start_ts >= ?", query.from],
      ["start_ts < ?", query.to],
    ];
    const used = filters.filter(([, value]) => value !== undefined);
    const clause = used.length > 0 ? ` WHERE ${used.map(([sql]) => sql).join(" AND ")}` : "";
    const sql = `SELECT * FROM consumer_sessions${clause} ORDER BY start_ts DESC LIMIT 5000`;
    const args = used.map(([, value]) => value ?? "");
    return (this.db.prepare(sql).all(...args) as Row[]).map(sessionOf);
  }

  /** Nach einem Neustart: offene Sitzungen enden mit ihrer letzten Aktualisierung */
  closeOpenSessions(): number {
    const result = this.db
      .prepare("UPDATE consumer_sessions SET end_ts = updated WHERE end_ts IS NULL")
      .run();
    return Number(result.changes);
  }

  /** Aufbewahrung: 1-Minuten-Werte vor `before` löschen */
  deleteMinutesBefore(before: number): number {
    const result = this.db.prepare("DELETE FROM series_1m WHERE ts < ?").run(before);
    return Number(result.changes);
  }

  private select(table: string, from: number, to: number, keys?: readonly string[]): Row[] {
    const filter = keys ? ` AND key IN (${placeholders(keys.length)})` : "";
    const sql = `SELECT * FROM ${table} WHERE ts >= ? AND ts < ?${filter} ORDER BY ts`;
    return this.db.prepare(sql).all(from, to, ...(keys ?? []));
  }

  private writeSessions(sessions: readonly SessionRecord[]): void {
    const statement = this.db.prepare(`INSERT OR REPLACE INTO ${SESSION_INTO}`);
    for (const s of sessions) statement.run(...sessionValues(s));
  }

  /** Zählt die Zeilen, die neu sind (`changes` 0 = schon vorhanden) */
  private insertNew(into: string, rows: readonly (string | number | null)[][]): number {
    const statement = this.db.prepare(`INSERT OR IGNORE INTO ${into}`);
    return rows.filter((values) => Number(statement.run(...values).changes) > 0).length;
  }
}

function quarterValues(r: QuarterRow): (string | number)[] {
  return [r.key, r.ts, r.avg, r.energy];
}

function dayValues(r: DayRow): (string | number | null)[] {
  return [r.key, r.day, r.importWh, r.exportWh, r.cost];
}

function sessionValues(s: SessionRecord): (string | number | null)[] {
  return [s.id, s.consumer, s.name, s.kind, s.start, s.end, s.energy, s.solar, s.cost, s.updated];
}

function sessionOf(row: Row): SessionRecord {
  return {
    ...{ id: String(row.id), consumer: String(row.consumer), name: String(row.name) },
    ...{ kind: String(row.kind), start: num(row.start_ts), end: numOrNull(row.end_ts) },
    ...{ energy: num(row.energy_wh), solar: num(row.solar_wh), cost: numOrNull(row.cost) },
    updated: num(row.updated),
  };
}
