// Laufzeit pro Verbraucher im aktuellen Sollzeit-Fenster: im Speicher, etwa alle 5 min im KV
import type { AddonKv } from "@voltgate/sdk/worker";

const KV_KEY = "runtime";
const SAVE_EVERY_MS = 5 * 60_000;
/** Längere Lücken (Neustart, Ausfall) zählen nur bis hierhin */
const MAX_GAP_MS = 5 * 60_000;

export interface RuntimeEntry {
  windowStart: number;
  ms: number;
  lastTs: number;
  lastOn: boolean;
}

export class RuntimeTracker {
  private entries = new Map<string, RuntimeEntry>();
  private kv: AddonKv | undefined;
  private savedAt = -Infinity;

  async load(kv: AddonKv): Promise<void> {
    this.kv = kv;
    const stored = await kv.get<Record<string, RuntimeEntry>>(KV_KEY);
    this.entries = new Map(Object.entries(stored ?? {}));
  }

  /** Zählt die Zeit seit dem letzten Aufruf, wenn das Gerät da lief; liefert die Laufzeit im Fenster */
  track(node: string, windowStart: number, now: number, on: boolean): number {
    const previous = this.entries.get(node);
    const entry =
      previous?.windowStart === windowStart
        ? previous
        : { windowStart, ms: 0, lastTs: now, lastOn: false };
    entry.ms += elapsed(entry, now);
    entry.lastTs = now;
    entry.lastOn = on;
    this.entries.set(node, entry);
    return entry.ms;
  }

  /** Laufzeit im Fenster bis `now` wie `track`, ohne etwas zu ändern; 0 bei anderem Fenster */
  peek(node: string, windowStart: number, now: number): number {
    const entry = this.entries.get(node);
    if (entry?.windowStart !== windowStart) return 0;
    return entry.ms + elapsed(entry, now);
  }

  /** Speichert höchstens alle 5 min */
  async save(now: number): Promise<void> {
    if (now - this.savedAt < SAVE_EVERY_MS) return;
    this.savedAt = now;
    await this.flush();
  }

  /** Speichert sofort (beim Stoppen) */
  async flush(): Promise<void> {
    await this.kv?.set(KV_KEY, Object.fromEntries(this.entries));
  }
}

/** Laufzeit seit dem letzten Aufruf, wenn das Gerät da lief (höchstens `MAX_GAP_MS`) */
function elapsed(entry: RuntimeEntry, now: number): number {
  return entry.lastOn ? Math.min(Math.max(now - entry.lastTs, 0), MAX_GAP_MS) : 0;
}
