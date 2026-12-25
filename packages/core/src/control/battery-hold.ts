// „Halten, solange läuft“ am Speicher (→ ADR-039), rein: Läuft ein Verbraucher aus der Liste eines
// Speichers, hält der Core ihn; nach dem Stopp des letzten noch `HOLD_AFTER_MS`. Der Zeitpunkt „lief
// zuletzt“ liegt nur im Speicher; nach einem Neustart gibt es keinen Nachlauf.
import type { SiteNode } from "@voltgate/sdk/schema";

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

/** Aktives Halten: laufender Verbraucher (`after: null`) bzw. Nachlauf seit `after` Sekunden */
export interface Hold {
  consumer: string;
  after: number | null;
}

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
  running: ReadonlySet<string>,
  now: number,
): void {
  const ids = new Set(storages.map((storage) => storage.id));
  for (const id of [...last.keys()]) if (!ids.has(id)) last.delete(id);
  for (const storage of storages) {
    const consumer = storage.holdWhile.find((id) => running.has(id));
    if (consumer !== undefined) last.set(storage.id, { consumer, at: now });
  }
}

/** Halten eines Speichers: ein laufender Verbraucher geht vor dem Nachlauf; sonst `null` */
export function holdOf(
  storage: HoldStorage,
  last: ReadonlyMap<string, LastRunning>,
  running: ReadonlySet<string>,
  now: number,
): Hold | null {
  const consumer = storage.holdWhile.find((id) => running.has(id));
  if (consumer !== undefined) return { consumer, after: null };
  const entry = last.get(storage.id);
  if (!entry || now - entry.at >= HOLD_AFTER_MS) return null;
  return { consumer: entry.consumer, after: Math.round((now - entry.at) / 1000) };
}

/** Aktives Halten aller Speicher mit Liste */
export function holdsOf(
  storages: readonly HoldStorage[],
  last: ReadonlyMap<string, LastRunning>,
  running: ReadonlySet<string>,
  now: number,
): Map<string, Hold> {
  const holds = new Map<string, Hold>();
  for (const storage of storages) {
    const hold = holdOf(storage, last, running, now);
    if (hold) holds.set(storage.id, hold);
  }
  return holds;
}
