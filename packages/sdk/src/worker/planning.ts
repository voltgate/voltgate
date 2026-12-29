// Planungshilfen für Strategien: Viertelstunden bis zu einem Zeitpunkt mit Tarifpreis und Auswahl
// der günstigsten bzw. spätesten, bis eine Dauer gedeckt ist
import { QUARTER_MS } from "../schema/history.js";
import type { ImageSlot } from "../schema/strategy.js";
import { slotAt } from "../slots.js";

export { QUARTER_MS };

/** Viertelstunde (am Anfang bzw. Ende angeschnitten) mit Preis in ct/kWh, ohne Tarif `null` */
export interface PlannedSlot {
  start: number;
  end: number;
  price: number | null;
}

/** Viertelstunden zwischen `now` und `end` mit dem Preis des Tarif-Slots an ihrem Beginn */
export function quarters(now: number, end: number, tariff: readonly ImageSlot[]): PlannedSlot[] {
  const list: PlannedSlot[] = [];
  for (let start = Math.floor(now / QUARTER_MS) * QUARTER_MS; start < end; start += QUARTER_MS) {
    const from = Math.max(start, now);
    const to = Math.min(start + QUARTER_MS, end);
    list.push({ start: from, end: to, price: slotAt(tariff, from)?.value ?? null });
  }
  return list;
}

/**
 * Günstigste Viertelstunden, bis `missingMs` gedeckt ist, aufsteigend nach Zeit. Bei gleichem Preis
 * gewinnt die spätere (die PV kann bis dahin noch liefern); ohne Preis kommen sie zuletzt, dann
 * ebenfalls die späteren zuerst. Ganz ohne Preise sind das die spätesten Viertelstunden.
 */
export function cheapestSlots(slots: readonly PlannedSlot[], missingMs: number): PlannedSlot[] {
  const byPrice = [...slots].sort(
    (a, b) => (a.price ?? Infinity) - (b.price ?? Infinity) || b.start - a.start,
  );
  const chosen: PlannedSlot[] = [];
  let covered = 0;
  for (const slot of byPrice) {
    if (covered >= missingMs) break;
    chosen.push(slot);
    covered += slot.end - slot.start;
  }
  return chosen.sort((a, b) => a.start - b.start);
}
