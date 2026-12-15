// Ladeplan (rein): erwarteter PV-Überschuss bis zur Deadline (Prognose minus Hausverbrauch, höchstens
// die Ladeleistung) deckt einen Teil der fehlenden Energie; der Rest kommt aus dem Netz, in den
// günstigsten Viertelstunden (mit Tarif) bzw. den spätesten (ohne Tarif). Weil der Plan in jedem
// Zyklus mit der tatsächlich geladenen Energie neu entsteht, beginnt das Laden früher, wenn er zurückliegt.
import {
  cheapestSlots,
  quarters,
  slotEnergy,
  type ImageSlot,
  type PlannedSlot,
} from "@voltgate/sdk/worker";

const HOUR_MS = 3_600_000;

export interface PlanInput {
  now: number;
  deadline: number;
  missingWh: number;
  /** Ladeleistung [W] */
  powerW: number;
  forecast: readonly ImageSlot[];
  tariff: readonly ImageSlot[];
  /** Erwarteter Hausverbrauch [W] */
  house: (ts: number) => number;
}

export interface ChargePlan {
  pvWh: number;
  gridWh: number;
  /** Netz-Viertelstunden, aufsteigend */
  slots: PlannedSlot[];
}

export function planCharge(input: PlanInput): ChargePlan {
  if (input.missingWh <= 0 || input.powerW <= 0 || input.deadline <= input.now) {
    return { pvWh: 0, gridWh: 0, slots: [] };
  }
  const candidates = quarters(input.now, input.deadline, input.tariff);
  const pvWh = Math.min(input.missingWh, surplusWh(candidates, input));
  const gridWh = input.missingWh - pvWh;
  const gridMs = Math.ceil((gridWh / input.powerW) * HOUR_MS);
  return { pvWh, gridWh, slots: gridMs > 0 ? cheapestSlots(candidates, gridMs) : [] };
}

/** PV-Überschuss, den der Verbraucher aufnehmen kann, summiert über die Viertelstunden [Wh] */
function surplusWh(slots: readonly PlannedSlot[], input: PlanInput): number {
  let wh = 0;
  for (const slot of slots) {
    const hours = (slot.end - slot.start) / HOUR_MS;
    const pvW = slotEnergy(input.forecast, slot.start, slot.end) / hours;
    const surplusW = Math.max(0, pvW - input.house(slot.start));
    wh += Math.min(input.powerW, surplusW) * hours;
  }
  return wh;
}
