// Summen aus den Werten der Knoten (`site.live`) mit der schlechtesten Qualität ihrer Teile. Rein, damit
// Core (`home`, Verlauf), Shell und Views dieselbe Regel nutzen (→ ADR-006): Die Oberfläche zeigt den
// Wert mit Hinweis, der Verlauf speichert nur `good`.
import type { Quality } from "./schema/capabilities.js";
import type { LiveNode } from "./schema/site.js";

export interface LiveTotal {
  value: number;
  /** Schlechteste Qualität der Teile: `error` vor `stale` vor `good` */
  quality: Quality;
}

/** Unter dieser Leistung [W] gilt ein Erzeuger ohne guten Wert als nachts abgeschaltet (0 W, `good`) */
export const NIGHT_PV_MAX_W = 50;

const ORDER: readonly Quality[] = ["good", "stale", "error"];

const worst = (a: Quality, b: Quality) => (ORDER.indexOf(a) >= ORDER.indexOf(b) ? a : b);

/**
 * Summe der Leistung [W] aller Knoten einer Art. `null` ohne Knoten dieser Art oder wenn einer noch
 * keinen Wert hat: Eine Teilsumme wäre falsch.
 */
export function liveTotal(nodes: readonly LiveNode[], type: LiveNode["type"]): LiveTotal | null {
  const parts = nodes.filter((node) => node.type === type).map(partOf);
  return parts.length === 0 ? null : addUp(parts);
}

function addUp(parts: readonly (LiveTotal | null)[]): LiveTotal | null {
  let total: LiveTotal = { value: 0, quality: "good" };
  for (const part of parts) {
    if (part === null) return null;
    total = { value: total.value + part.value, quality: worst(total.quality, part.quality) };
  }
  return total;
}

function partOf(node: LiveNode): LiveTotal | null {
  if (node.power === null) return null;
  const quality = node.quality ?? "error";
  const asleep = node.type === "producer" && Math.abs(node.power) < NIGHT_PV_MAX_W;
  if (quality !== "good" && asleep) return { value: 0, quality: "good" };
  return { value: node.power, quality };
}

/**
 * Verbrauch [W] als Bilanz aus Netz, PV und Batterie; ohne PV bzw. Batterie zählen sie 0. `null` ohne
 * Netzwert und wenn einem Erzeuger oder Speicher noch der Wert fehlt.
 */
export function liveConsumption(nodes: readonly LiveNode[]): LiveTotal | null {
  const present = (type: LiveNode["type"]) => nodes.some((node) => node.type === type);
  const sources = (["producer", "storage"] as const).filter(present);
  return addUp([liveTotal(nodes, "grid"), ...sources.map((type) => liveTotal(nodes, type))]);
}

/**
 * Mittlerer Ladestand [%] der Speicher, die einen melden, sonst `null`. Die Qualität folgt der Leistung
 * des Speichers; ohne Leistungswert zählt er als `error`.
 */
export function liveSoc(nodes: readonly LiveNode[]): LiveTotal | null {
  const parts = nodes.flatMap(({ type, soc, quality }): LiveTotal[] =>
    type === "storage" && typeof soc === "number"
      ? [{ value: soc, quality: quality ?? "error" }]
      : [],
  );
  const sum = parts.length === 0 ? null : addUp(parts);
  return sum && { ...sum, value: sum.value / parts.length };
}

/**
 * Hausverbrauch [W]: Bilanz ohne die Verbraucher mit gutem Wert (die übrigen stecken im Haus). `null`,
 * wenn die Bilanz fehlt oder nicht `good` ist.
 */
export function liveHome(nodes: readonly LiveNode[]): number | null {
  const total = liveConsumption(nodes);
  if (total?.quality !== "good") return null;
  return nodes
    .filter((node) => node.type === "consumer" && node.quality === "good")
    .reduce((rest, node) => rest - (node.power ?? 0), total.value);
}
