// Sollzeiten: Fenster bis zur Deadline und Auswahl der günstigsten Viertelstunden (aus dem SDK)
import {
  addDays,
  atLocalTime,
  cheapestSlots,
  dayOf,
  quarters,
  type ImageSlot,
  type PlannedSlot,
} from "@voltgate/sdk/worker";

export interface Window {
  start: number;
  end: number;
}

/** Von der letzten bis zur nächsten Deadline (`minutes` nach Mitternacht) in der Zeitzone */
export function deadlineWindow(now: number, minutes: number, timezone: string): Window {
  const today = dayOf(now, timezone);
  const todays = atLocalTime(today, minutes, timezone);
  if (todays > now) {
    return { start: atLocalTime(addDays(today, -1), minutes, timezone), end: todays };
  }
  return { start: todays, end: atLocalTime(addDays(today, 1), minutes, timezone) };
}

/** Plan für die fehlende Laufzeit `missingMs` zwischen `now` und `end`; nichts, wenn sie erreicht ist */
export function planSlots(
  now: number,
  end: number,
  missingMs: number,
  tariff: readonly ImageSlot[],
): PlannedSlot[] {
  return missingMs > 0 ? cheapestSlots(quarters(now, end, tariff), missingMs) : [];
}
