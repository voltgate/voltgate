// Uhrzeit mit Tag für die Texte der Strategie `forecast`: Der Plan reicht bis zu 48 h, eine Uhrzeit
// allein wäre ab 24 h nicht mehr eindeutig
import { addDays, dayOf, timeOfDay } from "@voltgate/sdk/worker";

const DAY_MS = 24 * 3_600_000;

/** Endung des Textschlüssels: unter 24 h keine, sonst „morgen“ bzw. „übermorgen“ */
export type DaySuffix = "" | "Tomorrow" | "DayAfter";

export function dayText(
  ts: number,
  now: number,
  timezone: string,
): { day: DaySuffix; time: string } {
  const time = timeOfDay(ts, timezone);
  if (ts < now + DAY_MS) return { day: "", time };
  const tomorrow = addDays(dayOf(now, timezone), 1);
  return { day: dayOf(ts, timezone) === tomorrow ? "Tomorrow" : "DayAfter", time };
}
