// Zeitreihen aus Slots (`{start, end, value}`): Slot zu einem Zeitpunkt, Energie in einem Zeitraum und
// Summe mehrerer Reihen.
// Rein und ohne Abhängigkeiten, damit Core, Worker und Views dieselben Funktionen nutzen.

/** Slot einer Leistungs- oder Preisreihe (gleiche Form wie `ImageSlot`) */
export interface ValueSlot {
  start: number;
  end: number;
  value: number;
}

/** Slot, der den Zeitpunkt `ts` enthält (Beginn eingeschlossen, Ende nicht), sonst `undefined` */
export function slotAt<T extends { start: number; end: number }>(
  slots: readonly T[],
  ts: number,
): T | undefined {
  return slots.find((slot) => slot.start <= ts && ts < slot.end);
}

/**
 * Energie [Wh] einer Leistungsreihe (`value` in W) im Zeitraum `from`…`to`; Slots, die den Zeitraum
 * nur teilweise abdecken, zählen anteilig (z. B. Rest der PV-Prognose für heute)
 */
export function slotEnergy(slots: readonly ValueSlot[], from: number, to: number): number {
  let wh = 0;
  for (const slot of slots) {
    const overlap = Math.min(slot.end, to) - Math.max(slot.start, from);
    if (overlap > 0) wh += (slot.value * overlap) / 3_600_000;
  }
  return wh;
}

/**
 * Summe mehrerer Leistungsreihen (z. B. PV-Prognosen mehrerer Dachflächen). Die Grenzen aller Slots
 * teilen die Zeit; jeder Abschnitt, den mindestens eine Reihe abdeckt, erhält die Summe der Werte.
 */
export function sumSlots(series: readonly (readonly ValueSlot[])[]): ValueSlot[] {
  const all = series.flat();
  const bounds = [...new Set(all.flatMap((slot) => [slot.start, slot.end]))].sort((a, b) => a - b);
  const result: ValueSlot[] = [];
  for (let i = 0; i + 1 < bounds.length; i++) {
    const start = bounds[i];
    const end = bounds[i + 1];
    const covering = all.filter((slot) => slot.start <= start && end <= slot.end);
    if (covering.length === 0) continue;
    result.push({ start, end, value: covering.reduce((sum, slot) => sum + slot.value, 0) });
  }
  return result;
}
