// Werte der Anlage pro Knoten (Leistung, SoC, Qualität) und Hausverbrauch aus den Datenpunkten
import type { DatapointEntry, LiveNode, Quality, SiteLive, SiteNode } from "@voltgate/sdk/schema";

/** Liefert den Datenpunkt eines Geräts oder `undefined` */
export type ReadDatapoint = (
  device: string,
  capability: string,
  key: string,
) => DatapointEntry | undefined;

/** Leistung (mit Vorzeichen laut docs/capabilities.md) und SoC eines Knotens */
export function liveNode(node: SiteNode, read: ReadDatapoint): LiveNode {
  const base = { id: node.id, type: node.type, name: node.name, parent: node.parent };
  if (node.device === undefined) return { ...base, power: null, quality: null };
  if (node.type === "storage") {
    const power = read(node.device, "battery@1", "power");
    const soc = read(node.device, "battery@1", "soc");
    return { ...base, ...valueOf(power), soc: numberOf(soc) };
  }
  return { ...base, ...valueOf(read(node.device, "meter.power@1", "power")) };
}

function valueOf(entry: DatapointEntry | undefined): {
  power: number | null;
  quality: Quality | null;
} {
  return { power: numberOf(entry), quality: entry?.quality ?? null };
}

function numberOf(entry: DatapointEntry | undefined): number | null {
  return typeof entry?.value === "number" ? entry.value : null;
}

/** `home` = Netz + PV + Batterie − Summe(Verbraucher); ohne Netzwert `null` */
export function homePower(nodes: readonly LiveNode[]): number | null {
  const grid = nodes.find((node) => node.type === "grid")?.power;
  if (grid === null || grid === undefined) return null;
  const sum = (type: LiveNode["type"]) =>
    nodes
      .filter((node) => node.type === type)
      .reduce((total, node) => total + (node.power ?? 0), 0);
  return grid + sum("producer") + sum("storage") - sum("consumer");
}

export function computeLive(nodes: readonly SiteNode[], read: ReadDatapoint, ts: number): SiteLive {
  const live = nodes.map((node) => liveNode(node, read));
  return { ts, home: homePower(live), nodes: live };
}
