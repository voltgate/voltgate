// Werte eines Zyklus aus den Anlagenwerten: Netz, PV, Batterie (Leistung, SoC), Haus und jeder
// Verbraucher-Knoten. Nur Werte mit Qualität `good`; eine Summe fehlt, wenn ein Teil fehlt.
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
  for (const [type, key] of SUMS) {
    const sum = sumOf(live.nodes.filter((node) => node.type === type));
    if (sum !== null) values.set(key, sum);
  }
  const soc = socOf(live.nodes.filter((node) => node.type === "storage"));
  if (soc !== null) values.set("battery.soc", soc);
  if (live.home !== null && values.has(GRID_KEY)) values.set("home.power", live.home);
  for (const node of live.nodes) {
    if (node.type === "consumer" && isGood(node)) values.set(consumerKey(node.id), node.power ?? 0);
  }
  return values;
}

function isGood(node: LiveNode): boolean {
  return node.quality === "good" && node.power !== null;
}

/** Summe der Knoten mit Gerät; `null`, wenn keiner da ist oder einer keinen guten Wert hat */
function sumOf(nodes: readonly LiveNode[]): number | null {
  const measured = nodes.filter((node) => node.quality !== null);
  if (measured.length === 0 || !measured.every(isGood)) return null;
  return measured.reduce((total, node) => total + (node.power ?? 0), 0);
}

/** Mittlerer SoC der Speicher mit gutem Wert */
function socOf(nodes: readonly LiveNode[]): number | null {
  const socs = nodes
    .filter((node) => node.quality === "good" && typeof node.soc === "number")
    .map((node) => node.soc ?? 0);
  return socs.length > 0 ? socs.reduce((a, b) => a + b, 0) / socs.length : null;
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
  const slot = list.find((each) => each.start <= ts && ts < each.end);
  return {
    price: slot?.price ?? null,
    currency: typeof currency?.value === "string" ? currency.value : null,
  };
}
