// Werte eines Zyklus aus den Anlagenwerten: Netz, PV, Batterie (Leistung, SoC), Haus und jeder
// Verbraucher-Knoten. Nur Werte mit Qualität `good`; die Regel für Summen steht in `live-totals.ts` im SDK.
import { liveSoc, liveTotal, slotAt, type LiveTotal } from "@voltgate/sdk/internal";
import type { DatapointEntry, LiveNode, NodeType, SiteLive } from "@voltgate/sdk/schema";

/** Schlüssel der Netzleistung; nur er trägt Kosten */
export const GRID_KEY = "grid.power";

export const consumerKey = (id: string) => `consumer:${id}.power`;

/** Schlüssel der Messreihen pro Knotentyp */
const SUMS: [NodeType, string][] = [
  ["grid", GRID_KEY],
  ["producer", "pv.power"],
  ["storage", "battery.power"],
];

export function sampleOf(live: SiteLive): Map<string, number> {
  const values = new Map<string, number>();
  const add = (key: string, total: LiveTotal | null) => {
    if (total?.quality === "good") values.set(key, total.value);
  };
  for (const [type, key] of SUMS) add(key, liveTotal(live.nodes, type));
  add("battery.soc", liveSoc(live.nodes));
  if (live.home !== null) values.set("home.power", live.home);
  for (const node of live.nodes) {
    if (node.type === "consumer" && isGood(node)) values.set(consumerKey(node.id), node.power ?? 0);
  }
  return values;
}

function isGood(node: LiveNode): boolean {
  return node.quality === "good" && node.power !== null;
}

/** Anteil des Netzbezugs an allen Quellen (Netz, PV, Entladung); `null` ohne Netzwert */
export function gridShareOf(values: ReadonlyMap<string, number>): number | null {
  const grid = values.get(GRID_KEY);
  if (grid === undefined) return null;
  const imported = Math.max(0, grid);
  const supply =
    imported + (values.get("pv.power") ?? 0) + Math.max(0, values.get("battery.power") ?? 0);
  return supply > 0 ? imported / supply : 0;
}

/** Ein Slot von `tariff.prices@1` */
interface PriceSlot {
  start: number;
  end: number;
  price: number;
}

function isSlot(value: unknown): value is PriceSlot {
  const slot = value as PriceSlot;
  return (
    typeof slot?.start === "number" &&
    typeof slot.end === "number" &&
    typeof slot.price === "number"
  );
}

/** Preis (ct/kWh) zum Zeitpunkt und Währung aus dem ersten Gerät mit `tariff.prices@1` */
export function tariffAt(
  entries: readonly DatapointEntry[],
  ts: number,
): { price: number | null; currency: string | null } {
  const slots = entries.find((entry) => entry.key === "slots");
  const currency = entries.find(
    (entry) => entry.key === "currency" && entry.device === slots?.device,
  );
  const list = Array.isArray(slots?.value) ? slots.value.filter(isSlot) : [];
  return {
    price: slotAt(list, ts)?.price ?? null,
    currency: typeof currency?.value === "string" ? currency.value : null,
  };
}
