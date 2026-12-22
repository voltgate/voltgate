// Stand der Pläne pro Verbraucher: geladene Energie bis zur Deadline. Im Speicher, etwa alle 5 min
// und beim Stoppen im KV, damit ein Neustart den Fortschritt nicht verliert.
import type { AddonKv } from "@voltgate/sdk/worker";

const KV_KEY = "plans";
const SAVE_EVERY_MS = 5 * 60_000;
/** Längere Lücken (Neustart, Ausfall) zählen nur bis hierhin */
const MAX_GAP_MS = 5 * 60_000;

export interface PlanState {
  deadline: number;
  /** Geladene Energie seit Beginn des aktiven Fensters [Wh] */
  wh: number;
  last: number;
  /** Kennung eines einmaligen Plans, bei Wiederholung `null` */
  once: string | null;
  /** Deadline vorbei und ausgewertet (`plan.missed` höchstens einmal) */
  closed: boolean;
  /**
   * In diesem Planfenster wurde ohne Messwert mit der eingetragenen Leistung geschätzt; ältere
   * Stände ohne Feld gelten als `false`
   */
  estimated?: boolean;
}

export class PlanStore {
  private states = new Map<string, PlanState>();
  private kv: AddonKv | undefined;
  private savedAt = -Infinity;

  async load(kv: AddonKv): Promise<void> {
    this.kv = kv;
    const stored = await kv.get<Record<string, PlanState>>(KV_KEY);
    this.states = new Map(Object.entries(stored ?? {}));
  }

  get(node: string): PlanState | undefined {
    return this.states.get(node);
  }

  set(node: string, state: PlanState): void {
    this.states.set(node, state);
  }

  delete(node: string): void {
    this.states.delete(node);
  }

  /** Speichert höchstens alle 5 min */
  async save(now: number): Promise<void> {
    if (now - this.savedAt < SAVE_EVERY_MS) return;
    this.savedAt = now;
    await this.flush();
  }

  /** Speichert sofort (beim Stoppen) */
  async flush(): Promise<void> {
    await this.kv?.set(KV_KEY, Object.fromEntries(this.states));
  }
}

/** Zählt die Energie seit dem letzten Aufruf (Leistung des Verbrauchers, höchstens bis `until`) */
export function integrate(state: PlanState, now: number, power: number, until = now): void {
  const to = Math.min(now, until);
  const gap = Math.min(Math.max(to - state.last, 0), MAX_GAP_MS);
  state.wh += (Math.max(0, power) * gap) / 3_600_000;
  state.last = now;
}
