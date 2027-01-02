// Vergütung für Einspeisung prüfen und sortieren (rein), für die Route und den Import eines Backups
import { addDays, HttpError } from "@voltgate/sdk/internal";
import type { FeedInRate } from "@voltgate/sdk/schema";

/** Sätze aufsteigend nach `from`, der von Anfang an gültige zuerst; wirft 422 bei ungültigen */
export function checkedFeedIn(rates: readonly FeedInRate[]): FeedInRate[] {
  const seen = new Set<string | null>();
  for (const { from } of rates) {
    if (from !== null && !isCalendarDay(from))
      throw new HttpError(422, "feed-in-date-invalid", `${from} is not a date`, { from });
    if (seen.has(from))
      throw new HttpError(422, "feed-in-date-duplicate", `Two rates start at ${from}`, { from });
    seen.add(from);
  }
  if (rates.length > 0 && !seen.has(null))
    throw new HttpError(422, "feed-in-start-missing", "No rate applies from the beginning");
  return [...rates].sort((a, b) => ((a.from ?? "") < (b.from ?? "") ? -1 : 1));
}

/** Das Schema prüft nur das Muster; `2029-02-31` ergäbe im Kalender den 3. März */
function isCalendarDay(day: string): boolean {
  return addDays(day, 0) === day;
}
