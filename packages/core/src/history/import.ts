// RPC `history.import`: fremde Historie (z. B. aus evcc) in history.db übernehmen. Ein Block läuft in
// einer Transaktion; vorhandene Intervalle, Tage und Sitzungen bleiben unverändert (INSERT OR IGNORE).
// Sitzungen, die voltgate schon überwiegend selbst aufgezeichnet hat, werden ausgelassen. Ein Tag, den voltgate
// nur teilweise kennt, wächst mit den neuen Viertelstunden.
import { HttpError } from "@voltgate/sdk/internal";
import type {
  ConsumerStatus,
  HistoryImport,
  HistoryImportResult,
  ImportSession,
} from "@voltgate/sdk/schema";
import type { DayRow } from "./aggregate.js";
import type { HistoryRepo, ImportRows, SessionSpan } from "./history-repo.js";

/** Stunden pro Viertelstunde: Mittelwert [W] = Energie [Wh] × 4 */
const QUARTERS_PER_HOUR = 4;
/** Ab diesem Anteil ihrer Dauer gilt eine Sitzung als schon aufgezeichnet */
const OVERLAP_SHARE = 0.5;

type Consumers = ReadonlyMap<string, Pick<ConsumerStatus, "name" | "kind">>;

export interface ImportOutcome {
  result: HistoryImportResult;
  /** Ausgelassene Sitzungen, die schon aufgezeichnet sind (in `result.skipped.sessions` enthalten) */
  overlapping: number;
  /** Tage, deren gespeicherter Wert durch neue Viertelstunden gestiegen ist */
  completed: DayRow[];
}

/** Angaben des Hauses zu einem Block */
export interface ImportSite {
  consumers: Consumers;
  timezone: string;
}

/** Schreibt einen Block; Sitzungen nur für bekannte Verbraucher, ihre Id mit `<addon>:` davor */
export function importHistory(
  repo: Pick<HistoryRepo, "importRows" | "foreignSessions">,
  addon: string,
  batch: HistoryImport,
  { consumers, timezone }: ImportSite,
): ImportOutcome {
  const sessions = batch.sessions ?? [];
  assertSessions(sessions, consumers);
  const fresh = newSessions(repo, addon, sessions);
  const rows = rowsOf(addon, { ...batch, sessions: fresh }, consumers);
  const { completed, ...written } = repo.importRows(rows, timezone);
  const skipped = {
    quarters: rows.quarters.length - written.quarters,
    days: rows.days.length - written.days,
    sessions: sessions.length - written.sessions,
  };
  const overlapping = sessions.length - fresh.length;
  return { result: { written, skipped }, overlapping, completed };
}

/** Sitzungen des Blocks, die nicht schon von voltgate oder einem anderen Addon stammen */
function newSessions(
  repo: Pick<HistoryRepo, "foreignSessions">,
  addon: string,
  sessions: ImportSession[],
): ImportSession[] {
  if (sessions.length === 0) return [];
  const from = sessions.reduce((min, s) => Math.min(min, s.start), Infinity);
  const to = sessions.reduce((max, s) => Math.max(max, s.end), 0);
  // +1: auch ein Zeitraum, der genau mit einer Sitzung ohne Dauer beginnt
  return withoutOverlaps(sessions, repo.foreignSessions(addon, from, to + 1));
}

/** Lässt Sitzungen aus, deren Dauer mindestens zur Hälfte durch `spans` abgedeckt ist */
export function withoutOverlaps(
  sessions: readonly ImportSession[],
  spans: readonly SessionSpan[],
): ImportSession[] {
  const byConsumer = new Map<string, SessionSpan[]>();
  for (const span of spans) {
    const known = byConsumer.get(span.consumer);
    if (known) known.push(span);
    else byConsumer.set(span.consumer, [span]);
  }
  return sessions.filter((session) => !isCovered(session, byConsumer.get(session.consumer) ?? []));
}

function isCovered(session: ImportSession, spans: readonly SessionSpan[]): boolean {
  const { start, end } = session;
  if (start === end) return spans.some((span) => span.start <= start && start < span.end);
  const covered = spans.reduce(
    (sum, span) => sum + Math.max(0, Math.min(end, span.end) - Math.max(start, span.start)),
    0,
  );
  return covered >= (end - start) * OVERLAP_SHARE;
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
