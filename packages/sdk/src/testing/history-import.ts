// Ziel von `history.import` in Tests: wie der Core, vorhandene Intervalle, Tage und Sitzungen bleiben
import type {
  HistoryImport,
  HistoryImportResult,
  ImportDay,
  ImportQuarter,
  ImportSession,
} from "../schema/history.js";

export class ImportedHistory {
  /** Schlüssel `<key>@<ts>` */
  readonly quarters = new Map<string, ImportQuarter>();
  /** Schlüssel `<key>@<day>` */
  readonly days = new Map<string, ImportDay>();
  readonly sessions = new Map<string, ImportSession>();
  /** Anzahl der Aufrufe (Blöcke) */
  blocks = 0;

  add(batch: HistoryImport): HistoryImportResult {
    this.blocks++;
    const quarters = insert(this.quarters, batch.quarters, (row) => `${row.key}@${row.ts}`);
    const days = insert(this.days, batch.days, (row) => `${row.key}@${row.day}`);
    const sessions = insert(this.sessions, batch.sessions, (row) => row.id);
    return {
      written: { quarters: quarters.written, days: days.written, sessions: sessions.written },
      skipped: { quarters: quarters.skipped, days: days.skipped, sessions: sessions.skipped },
    };
  }
}

function insert<T>(target: Map<string, T>, rows: readonly T[] = [], keyOf: (row: T) => string) {
  let written = 0;
  for (const row of rows) {
    const key = keyOf(row);
    if (target.has(key)) continue;
    target.set(key, row);
    written++;
  }
  return { written, skipped: rows.length - written };
}
