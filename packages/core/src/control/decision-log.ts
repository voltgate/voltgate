// Entscheidungs-Log: 24 h im RAM. Zyklen mit Änderung stehen vollständig darin; gleiche Folgezyklen
// fasst der letzte Eintrag zusammen (`repeats`, `until`).
import type { DecisionEntry, DecisionQuery } from "@voltgate/sdk/schema";

export const LOG_RETENTION_MS = 24 * 3_600_000;
/** Obergrenze gegen Speicherwachstum (24 h bei 10 s ≈ 8640 Zyklen) */
export const LOG_MAX_ENTRIES = 10_000;

export type NewEntry = Omit<DecisionEntry, "until" | "repeats">;

export class DecisionLog {
  private entries: DecisionEntry[] = [];

  add(entry: NewEntry): void {
    const last = this.entries.at(-1);
    if (last && sameOutcome(last, entry)) {
      last.repeats++;
      last.until = entry.ts;
    } else {
      this.entries.push({ ...entry, until: entry.ts, repeats: 0 });
    }
    this.prune(entry.ts);
  }

  /** Neueste zuerst; mit `consumer` nur dessen Entscheidungen */
  list(query: DecisionQuery = {}): DecisionEntry[] {
    const since = query.since ?? 0;
    return this.entries
      .filter((entry) => entry.until >= since)
      .map((entry) => forConsumer(entry, query.consumer))
      .filter((entry) => entry !== undefined)
      .reverse();
  }

  get size(): number {
    return this.entries.length;
  }

  private prune(now: number): void {
    const cutoff = now - LOG_RETENTION_MS;
    const first = this.entries.findIndex((entry) => entry.until >= cutoff);
    if (first > 0) this.entries.splice(0, first);
    if (this.entries.length > LOG_MAX_ENTRIES)
      this.entries.splice(0, this.entries.length - LOG_MAX_ENTRIES);
  }
}

/**
 * Gleich: keine Änderung, gleiche Ziele, Gründe und Vorgaben (Parameter wie `available` oder der
 * Ablauf einer Vorgabe zählen nicht)
 */
function sameOutcome(last: DecisionEntry, next: NewEntry): boolean {
  if (last.dryRun !== next.dryRun) return false;
  if (next.decisions.some((d) => d.changed) || next.batteries.some((b) => b.changed)) return false;
  return outcomeKey(last) === outcomeKey(next);
}

function outcomeKey(entry: NewEntry): string {
  const decisions = entry.decisions.map((d) => [d.consumer, d.action, d.value, d.reason.key]);
  const directives = entry.directives.map((d) => [d.addon, d.target, d.kind, d.value]);
  const batteries = entry.batteries.map((b) => [b.storage, b.mode, b.reason.key]);
  return JSON.stringify([decisions, directives, batteries]);
}

function forConsumer(
  entry: DecisionEntry,
  consumer: string | undefined,
): DecisionEntry | undefined {
  if (consumer === undefined) return entry;
  const decisions = entry.decisions.filter((d) => d.consumer === consumer);
  return decisions.length > 0 ? { ...entry, decisions } : undefined;
}
