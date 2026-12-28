// „Halten, solange läuft“ am Speicher (→ ADR-039), rein: Läuft ein Verbraucher aus der Liste eines
// Speichers, hält der Core ihn; nach dem Stopp des letzten noch `HOLD_AFTER_MS`. Der Zeitpunkt „lief
// zuletzt“ liegt nur im Speicher; nach einem Neustart gibt es keinen Nachlauf. Ist ein Verbraucher ohne
// Messwert zu lange an (`expired` aus `runState`), hält er nicht mehr; der Speicher bleibt geführt,
// damit der Grund im Entscheidungs-Log steht.
import type { SiteNode } from "@voltgate/sdk/schema";
import type { RunState } from "./consumer-running.js";

/** So lange hält ein Speicher nach dem Stopp des letzten Verbrauchers aus seiner Liste noch */
export const HOLD_AFTER_MS = 60_000;

/** Speicher mit nicht leerer Liste „Halten, solange läuft“ */
export interface HoldStorage {
  id: string;
  holdWhile: readonly string[];
}

/** Zuletzt laufender Verbraucher der Liste je Speicher und wann er zuletzt lief */
export interface LastRunning {
  consumer: string;
  at: number;
}

/**
 * Aktives Halten: laufender Verbraucher (`after: null`) bzw. Nachlauf seit `after` Sekunden; mit
 * `expired` ist es beendet, weil `consumer` ohne Messwert zu lange an ist
 */
export interface Hold {
  consumer: string;
  after: number | null;
  expired: boolean;
}

/** Laufzustand je Verbraucher (`runState`) */
export type RunStates = ReadonlyMap<string, RunState>;

/** Speicher mit Liste aus den Settings der Knoten */
export function holdStorages(nodes: readonly SiteNode[]): HoldStorage[] {
  return nodes.flatMap((node) => {
    const list = node.settings.holdWhile;
    if (node.type !== "storage" || !Array.isArray(list) || list.length === 0) return [];
    return [{ id: node.id, holdWhile: list.map(String) }];
  });
}

/** Pflegt je Speicher den zuletzt laufenden Verbraucher; Speicher ohne Liste fallen heraus */
export function trackHolds(
  last: Map<string, LastRunning>,
  storages: readonly HoldStorage[],
  runs: RunStates,
  now: number,
): void {
  const ids = new Set(storages.map((storage) => storage.id));
  for (const id of [...last.keys()]) if (!ids.has(id)) last.delete(id);
  for (const storage of storages) {
    const consumer = firstWith(storage, runs, "running");
    if (consumer !== undefined) last.set(storage.id, { consumer, at: now });
  }
}

/** Halten eines Speichers in der Reihenfolge laufend, Nachlauf, abgelaufen; sonst `null` */
export function holdOf(
  storage: HoldStorage,
  last: ReadonlyMap<string, LastRunning>,
  runs: RunStates,
  now: number,
): Hold | null {
  const running = firstWith(storage, runs, "running");
  if (running !== undefined) return { consumer: running, after: null, expired: false };
  const entry = last.get(storage.id);
  if (entry && now - entry.at < HOLD_AFTER_MS) {
    const after = Math.round((now - entry.at) / 1000);
    return { consumer: entry.consumer, after, expired: false };
  }
  const expired = firstWith(storage, runs, "expired");
  return expired === undefined ? null : { consumer: expired, after: null, expired: true };
}

/** Erster Verbraucher der Liste mit diesem Laufzustand */
function firstWith(storage: HoldStorage, runs: RunStates, state: RunState): string | undefined {
  return storage.holdWhile.find((id) => runs.get(id) === state);
}

/** Halten aller Speicher mit Liste, auch abgelaufenes */
export function holdsOf(
  storages: readonly HoldStorage[],
  last: ReadonlyMap<string, LastRunning>,
  runs: RunStates,
  now: number,
): Map<string, Hold> {
  const holds = new Map<string, Hold>();
  for (const storage of storages) {
    const hold = holdOf(storage, last, runs, now);
    if (hold) holds.set(storage.id, hold);
  }
  return holds;
}
