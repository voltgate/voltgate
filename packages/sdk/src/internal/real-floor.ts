// Mindest-Echtzeit für Wartezeiten der Ausfall-Erkennung (Timeouts, Heartbeat) im Zeitraffer
import type { Clock } from "../clock.js";

/** Standard: echte Prozesse brauchen auch im Zeitraffer etwas echte Zeit für eine Antwort */
export const MIN_REAL_WAIT_MS = 1_000;

/**
 * Wartezeit `ms` (Uhr-Zeit), im Zeitraffer aber mindestens `minRealMs` echte Zeit. Ohne Zeitraffer
 * (auch mit `FakeClock`) bleibt `ms` unverändert, damit Tests die Zeiten exakt steuern.
 */
export function realFloor(clock: Clock, ms: number, minRealMs = MIN_REAL_WAIT_MS): number {
  return clock.timeScale > 1 ? Math.max(ms, minRealMs * clock.timeScale) : ms;
}
