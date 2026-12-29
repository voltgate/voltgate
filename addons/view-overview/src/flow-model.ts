// Energiefluss ohne DOM: vier feste Knoten um einen Mittelpunkt (PV oben, Netz links, Verbrauch rechts,
// Batterie unten), Richtung der Pfeilspitzen, Segmente der Batterie und die aktiven Geräte für den Fokus
// auf „Verbrauch“. Werte summiert über die Knoten einer Art, Verbrauch als Bilanz wie in den Kennzahlen.
import type { ConsumerMode, ConsumerStatus, LiveNode, SiteLive } from "@voltgate/sdk/schema";
import { liveConsumption, liveSoc, liveTotal, type LiveTotal } from "@voltgate/sdk/view";
import { hasNodes, IDLE_POWER, isStale, topConsumers } from "./kpis.js";

export type FlowNodeId = "pv" | "grid" | "consumption" | "battery";

export interface FlowNode {
  id: FlowNodeId;
  icon: string;
  /** Farb-Token */
  tone: string;
  power: number | null;
  soc: number | null;
  /** Mindestens ein Teil der Summe hat keinen guten Wert */
  stale: boolean;
  /** Drehung der Pfeilspitze in Grad (0 = nach rechts), ohne Fluss bzw. ohne Pfeil `null` */
  arrow: number | null;
  x: number;
  y: number;
}

export const WIDTH = 470;
export const HEIGHT = 236;
export const CENTER = { x: WIDTH / 2, y: HEIGHT / 2 };

const LAYOUT: Record<FlowNodeId, Pick<FlowNode, "icon" | "tone" | "x" | "y">> = {
  pv: { icon: "sun", tone: "pv", x: CENTER.x, y: 44 },
  grid: { icon: "grid", tone: "grid", x: 70, y: CENTER.y },
  consumption: { icon: "home", tone: "home", x: WIDTH - 70, y: CENTER.y },
  battery: { icon: "battery", tone: "battery", x: CENTER.x, y: HEIGHT - 44 },
};

/** Mitte des sichtbaren Linienstücks zwischen Knoten und Mittelpunkt */
export const ARROW_AT: Partial<Record<FlowNodeId, { x: number; y: number }>> = {
  pv: { x: CENTER.x, y: 93 },
  grid: { x: 165, y: CENTER.y },
  battery: { x: CENTER.x, y: 144 },
};

/** Pfeilspitze in Flussrichtung: PV und Netzbezug zum Mittelpunkt, Laden vom Mittelpunkt zur Batterie */
export function arrowOf(id: FlowNodeId, power: number | null): number | null {
  if (power === null || Math.abs(power) < IDLE_POWER) return null;
  if (id === "pv") return 90;
  if (id === "grid") return power > 0 ? 0 : 180;
  if (id === "battery") return power < 0 ? 90 : -90;
  return null;
}

function flowNode(id: FlowNodeId, total: LiveTotal | null): FlowNode {
  const power = total?.value ?? null;
  return {
    ...{ id, ...LAYOUT[id], power, soc: null },
    ...{ stale: isStale(total), arrow: arrowOf(id, power) },
  };
}

/** Die Knoten mit Position; Netz und Verbrauch immer, PV und Batterie nur, wenn es sie gibt */
export function flowNodes(live: SiteLive): FlowNode[] {
  const nodes: FlowNode[] = [];
  const sum = (type: LiveNode["type"]) => liveTotal(live.nodes, type);
  if (hasNodes(live, "producer")) nodes.push(flowNode("pv", sum("producer")));
  nodes.push(flowNode("grid", sum("grid")));
  nodes.push(flowNode("consumption", liveConsumption(live.nodes)));
  if (hasNodes(live, "storage")) nodes.push(batteryNode(live));
  return nodes;
}

/** Ladestand und Leistung haben ihre eigene Qualität (`liveSoc`); ein Hinweis genügt für beide */
function batteryNode(live: SiteLive): FlowNode {
  const node = flowNode("battery", liveTotal(live.nodes, "storage"));
  const soc = liveSoc(live.nodes);
  return { ...node, soc: soc?.value ?? null, stale: node.stale || isStale(soc) };
}

export type BatteryMotion = "charging" | "discharging" | "idle";

/** Speicher: + = Entladen, − = Laden */
export function batteryMotion(power: number | null): BatteryMotion {
  if (power === null || Math.abs(power) < IDLE_POWER) return "idle";
  return power < 0 ? "charging" : "discharging";
}

export type Segment = "off" | "on" | "filling" | "draining";

/** Vier Segmente nach Ladestand; beim Laden füllt sich das nächste, beim Entladen leert sich das oberste */
export function batterySegments(soc: number | null, motion: BatteryMotion): Segment[] {
  const lit = soc === null ? 0 : Math.min(4, Math.max(0, Math.ceil(soc / 25)));
  return [0, 1, 2, 3].map((index) => {
    if (motion === "charging" && index === Math.min(lit, 3)) return "filling";
    if (motion === "discharging" && index === lit - 1) return "draining";
    return index < lit ? "on" : "off";
  });
}

export interface FlowDevice {
  id: string;
  name: string;
  power: number;
  /** Modus der Regelung; Zähler ohne Schalter `null` */
  mode: ConsumerMode | null;
}

export interface FlowDevices {
  /** Die größten aktiven Verbraucher der ersten Ebene, absteigend */
  shown: FlowDevice[];
  /** Verbrauch ohne die gezeigten Geräte („Haus“), ohne Bilanz `null` */
  rest: number | null;
  /** Aktive Verbraucher, die im Rest stecken */
  hidden: number;
  /** Alle aktiven Verbraucher der ersten Ebene (Zahl am Ring) */
  count: number;
}

export const SHOWN_DEVICES = 3;

/** Aktive Geräte für den Fokus: wie die Kennzahl „Haus 1,1 kW · Luftentfeuchter 164 W“ ab 1 W */
export function flowDevices(live: SiteLive, consumers: readonly ConsumerStatus[]): FlowDevices {
  const active = topConsumers(live)
    .filter((node) => (node.power ?? 0) >= IDLE_POWER)
    .sort((a, b) => (b.power ?? 0) - (a.power ?? 0));
  const modeOf = (id: string) =>
    consumers.find((each) => each.id === id && each.kind !== "meter")?.mode ?? null;
  const shown = active.slice(0, SHOWN_DEVICES).map((node) => ({
    id: node.id,
    name: node.name,
    power: node.power ?? 0,
    mode: modeOf(node.id),
  }));
  const total = liveConsumption(live.nodes)?.value ?? null;
  const rest =
    total === null ? null : Math.max(0, total - shown.reduce((sum, d) => sum + d.power, 0));
  return { shown, rest, hidden: active.length - shown.length, count: active.length };
}
