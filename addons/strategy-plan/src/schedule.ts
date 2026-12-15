// Termine eines Ladeplans: nächste Deadline nach Wochentag oder einmalig, in der Zeitzone der Anlage
import { addDays, atLocalTime, dayOf, weekday } from "@voltgate/sdk/worker";

/** Ein Plan wird erst 24 h vor seiner Deadline aktiv (Energie zählen, Netz-Slots planen) */
export const ACTIVE_MS = 24 * 3_600_000;

/** Nächste Deadline nach `now` an einem gewählten Wochentag (0 = Montag), ohne Wochentag `null` */
export function nextRepeat(
  now: number,
  minutes: number,
  days: readonly boolean[],
  timezone: string,
): number | null {
  const today = dayOf(now, timezone);
  for (let offset = 0; offset <= 7; offset++) {
    const day = addDays(today, offset);
    if (!days[weekday(day)]) continue;
    const at = atLocalTime(day, minutes, timezone);
    if (at > now) return at;
  }
  return null;
}

/** Nächstes Auftreten der Uhrzeit nach `now` (heute oder morgen) */
export function nextOnce(now: number, minutes: number, timezone: string): number {
  const today = dayOf(now, timezone);
  const at = atLocalTime(today, minutes, timezone);
  return at > now ? at : atLocalTime(addDays(today, 1), minutes, timezone);
}

/** Aktiv: höchstens 24 h vor der Deadline und noch nicht vorbei */
export function isActive(now: number, deadline: number): boolean {
  return now < deadline && deadline - now <= ACTIVE_MS;
}
