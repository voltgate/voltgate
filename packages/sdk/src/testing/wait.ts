// Warten auf einen Zustand in Tests. Echte Zeit, weil Fake-Geräte über echtes HTTP antworten und
// Views über Microtasks rendern; die Uhr des Addons (FakeClock) bleibt davon unberührt
import { setTimeout as delay } from "node:timers/promises";
import { errorMessage } from "../internal/errors.js";

export interface WaitOptions {
  /** Höchstens so lange warten (echte Zeit), Standard 2000 ms */
  timeoutMs?: number;
  /** Abstand der Prüfungen, Standard 10 ms */
  intervalMs?: number;
}

/**
 * Ruft `check` wiederholt auf, bis es einen Wert liefert (nicht `undefined`, `null` oder `false`)
 * und nicht wirft. Nach `timeoutMs` wirft es mit dem letzten Fehler bzw. Wert.
 */
export async function waitFor<T>(
  check: () => T | null | undefined | false | Promise<T | null | undefined | false>,
  { timeoutMs = 2000, intervalMs = 10 }: WaitOptions = {},
): Promise<T> {
  let last: string;
  for (let waited = 0; ; waited += intervalMs) {
    try {
      const value = await check();
      if (value !== undefined && value !== null && value !== false) return value;
      last = `got ${String(value)}`;
    } catch (err) {
      last = errorMessage(err);
    }
    if (waited >= timeoutMs) throw new Error(`waitFor: timed out after ${timeoutMs} ms (${last})`);
    await delay(intervalMs);
  }
}
