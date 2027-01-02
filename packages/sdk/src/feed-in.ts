// Vergütung für Einspeisung an einem Tag. Rein und ohne TypeBox, damit Core, Shell und Übersicht
// denselben Satz nennen.
import type { FeedInRate } from "./schema/house.js";

/**
 * Satz [ct/kWh] am Tag `day` (`YYYY-MM-DD` in der Zeitzone des Hauses): der mit dem spätesten `from`
 * bis zu diesem Tag, `from: null` zählt als frühester. Ohne passenden Satz `null`. Die Reihenfolge
 * der Sätze spielt keine Rolle.
 */
export function feedInPriceAt(rates: readonly FeedInRate[], day: string): number | null {
  let current: FeedInRate | null = null;
  for (const rate of rates) {
    if (rate.from !== null && rate.from > day) continue;
    if (current === null || (rate.from ?? "") > (current.from ?? "")) current = rate;
  }
  return current?.price ?? null;
}
