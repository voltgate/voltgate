// RPC `history.import`: fremde Historie (z. B. aus evcc) in history.db übernehmen. Ein Block läuft in
// einer Transaktion; vorhandene Intervalle, Tage und Sitzungen bleiben unverändert (INSERT OR IGNORE).
import { HttpError } from "@voltgate/sdk/internal";
import type {
  ConsumerStatus,
  HistoryImport,
  HistoryImportResult,
  ImportSession,
} from "@voltgate/sdk/schema";
import type { HistoryRepo, ImportRows } from "./history-repo.js";

/** Stunden pro Viertelstunde: Mittelwert [W] = Energie [Wh] × 4 */
const QUARTERS_PER_HOUR = 4;

type Consumers = ReadonlyMap<string, Pick<ConsumerStatus, "name" | "kind">>;

/** Schreibt einen Block; Sitzungen nur für bekannte Verbraucher, ihre Id mit `<addon>:` davor */
export function importHistory(
  repo: Pick<HistoryRepo, "importRows">,
  addon: string,
  batch: HistoryImport,
  consumers: Consumers,
): HistoryImportResult {
  assertSessions(batch.sessions ?? [], consumers);
  const rows = rowsOf(addon, batch, consumers);
  const written = repo.importRows(rows);
  return {
    written,
    skipped: {
      quarters: rows.quarters.length - written.quarters,
      days: rows.days.length - written.days,
      sessions: rows.sessions.length - written.sessions,
    },
  };
}

function assertSessions(sessions: readonly ImportSession[], consumers: Consumers): void {
  const unknown = [...new Set(sessions.map((s) => s.consumer))].filter((id) => !consumers.has(id));
  if (unknown.length > 0)
    throw new HttpError(422, "unknown-consumer", `Unknown consumer: ${unknown.join(", ")}`, {
      consumers: unknown,
    });
  const reversed = sessions.find((s) => s.end < s.start);
  if (reversed)
    throw new HttpError(422, "invalid-session", `Session ${reversed.id} ends before it starts`);
}

/** Zeilen für history.db: Mittelwert aus der Energie, Sonnenanteil höchstens die Energie */
function rowsOf(addon: string, batch: HistoryImport, consumers: Consumers): ImportRows {
  return {
    quarters: (batch.quarters ?? []).map((row) => ({
      ...{ key: row.key, ts: row.ts, avg: row.energy * QUARTERS_PER_HOUR, energy: row.energy },
    })),
    days: (batch.days ?? []).map((row) => ({ ...row, cost: row.cost ?? null })),
    sessions: (batch.sessions ?? []).map((row) => sessionOf(addon, row, consumers)),
  };
}

function sessionOf(addon: string, row: ImportSession, consumers: Consumers) {
  const { name, kind } = consumers.get(row.consumer) ?? { name: row.consumer, kind: "switch" };
  return {
    ...{ id: `${addon}:${row.id}`, consumer: row.consumer, name, kind },
    ...{
      start: row.start,
      end: row.end,
      energy: row.energy,
      solar: Math.min(row.solar, row.energy),
    },
    ...{ cost: row.cost, updated: row.end },
  };
}
