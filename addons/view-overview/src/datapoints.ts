// Anlagenweite Datenpunkte der Übersicht (rein): PV-Prognose (`forecast.pv@1`) und Preise
// (`tariff.prices@1`) aus dem WS-Thema `datapoints`, das nach dem Snapshot nur Änderungen schickt
import type { DatapointEntry, DatapointList } from "@voltgate/sdk/schema";
import type { ValueSlot } from "@voltgate/sdk/view";

export type Datapoints = ReadonlyMap<string, DatapointEntry>;

/** Snapshot und Änderungen zusammenführen (Schlüssel Gerät, Capability, Datenpunkt) */
export function mergeDatapoints(previous: Datapoints | undefined, payload: unknown): Datapoints {
  const next = new Map(previous);
  for (const entry of (payload as DatapointList).datapoints) {
    next.set(`${entry.device}/${entry.capability}/${entry.key}`, entry);
  }
  return next;
}

/** Slots eines Datenpunkts als `{start, end, value}`; `field` ist `power` bzw. `price` */
function slotsOf(entry: DatapointEntry, field: "power" | "price"): ValueSlot[] {
  if (!Array.isArray(entry.value)) return [];
  return (entry.value as Record<string, unknown>[]).flatMap((slot) => {
    const { start, end } = slot;
    const value = slot[field];
    if (typeof start !== "number" || typeof end !== "number" || typeof value !== "number")
      return [];
    return [{ start, end, value }];
  });
}

function entriesOf(datapoints: Datapoints | undefined, capability: string): DatapointEntry[] {
  return [...(datapoints?.values() ?? [])]
    .filter((entry) => entry.capability === capability && entry.key === "slots")
    .sort((a, b) => a.device.localeCompare(b.device));
}

/** Prognose je Gerät (mehrere Dachflächen werden in den Kennzahlen summiert) */
export function forecastSeries(datapoints: Datapoints | undefined): ValueSlot[][] {
  return entriesOf(datapoints, "forecast.pv@1").map((entry) => slotsOf(entry, "power"));
}

/** Preise des ersten Geräts mit Tarif (wie im Strategie-Abbild), ohne Tarif `null` */
export function priceSeries(datapoints: Datapoints | undefined): ValueSlot[] | null {
  const entry = entriesOf(datapoints, "tariff.prices@1")[0];
  return entry ? slotsOf(entry, "price") : null;
}
