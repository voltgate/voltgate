// Grenzen von Stromkreisen und Netzanschluss: Spielraum pro Knoten aus der Messung des Knotens
// bzw. der Summe der Kinder. Die Last der geregelten Verbraucher zählt als frei, weil der Allocator
// sie neu verteilt; jede Zuteilung belegt danach alle Grenzen auf dem Pfad.
import { NOMINAL_VOLTAGE, type LimitLoad, type SiteNode } from "@voltgate/sdk/schema";
import { numberOf, readingOf, type ProcessImage } from "./process-image.js";

/** Leistung [W] und Strom pro Phase [A] */
export interface Load {
  w: number;
  a: number;
}

/** Freier Spielraum; `Infinity` ohne Grenze */
export interface Headroom {
  name: string;
  w: number;
  a: number;
}

export type Headrooms = Map<string, Headroom>;

/** Kleinster Spielraum auf dem Pfad und der Knoten, der ihn setzt */
export interface Cap extends Load {
  node: string | null;
}

export const NO_CAP: Cap = { w: Infinity, a: Infinity, node: null };

interface Limit {
  maxPower: number | null;
  maxCurrent: number | null;
}

function limitOf(node: SiteNode): Limit | null {
  if (node.type !== "grid" && node.type !== "circuit") return null;
  const read = (key: string) => {
    const value = node.settings[key];
    return typeof value === "number" ? value : null;
  };
  const limit = { maxPower: read("maxPower"), maxCurrent: read("maxCurrent") };
  return limit.maxPower === null && limit.maxCurrent === null ? null : limit;
}

/** Knoten mit Grenze vom Elternknoten des Verbrauchers bis zur Wurzel */
export function limitPath(nodes: readonly SiteNode[], id: string): string[] {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const path: string[] = [];
  let parent = byId.get(id)?.parent ?? null;
  for (let depth = 0; parent !== null && depth < nodes.length; depth++) {
    const node = byId.get(parent);
    if (!node) break;
    if (limitOf(node)) path.push(node.id);
    parent = node.parent;
  }
  return path;
}

/** Namen der Knoten mit Grenze auf dem Pfad (für die Anzeige) */
export function limitNames(nodes: readonly SiteNode[], id: string): string[] {
  const names = new Map(nodes.map((node) => [node.id, node.name]));
  return limitPath(nodes, id).map((node) => names.get(node) ?? node);
}

/**
 * Spielraum aller Knoten mit Grenze. `reclaimed` ist die aktuelle Last der geregelten Verbraucher;
 * sie wird zurückgegeben, weil der Allocator sie neu zuteilt.
 */
export function headroomsOf(
  nodes: readonly SiteNode[],
  image: ProcessImage,
  reclaimed: ReadonlyMap<string, Load>,
): Headrooms {
  const headrooms: Headrooms = new Map();
  for (const node of nodes) {
    const limit = limitOf(node);
    if (!limit) continue;
    const load = loadOf(node, nodes, image);
    headrooms.set(node.id, {
      name: node.name,
      w: limit.maxPower === null ? Infinity : limit.maxPower - load.w,
      a: limit.maxCurrent === null ? Infinity : limit.maxCurrent - load.a,
    });
  }
  for (const [id, load] of reclaimed) occupy(limitPath(nodes, id), headrooms, negate(load));
  return headrooms;
}

/** Kleinster Spielraum auf dem Pfad */
export function capOf(path: readonly string[], headrooms: Headrooms): Cap {
  let cap = NO_CAP;
  for (const id of path) {
    const room = headrooms.get(id);
    if (!room) continue;
    const tighter = room.w < cap.w || room.a < cap.a;
    if (tighter) cap = { w: Math.min(cap.w, room.w), a: Math.min(cap.a, room.a), node: id };
  }
  return cap;
}

/** Zuteilung belegt alle Grenzen auf dem Pfad */
export function occupy(path: readonly string[], headrooms: Headrooms, load: Load): void {
  for (const id of path) {
    const room = headrooms.get(id);
    if (room) headrooms.set(id, { ...room, w: room.w - load.w, a: room.a - load.a });
  }
}

/** Last eines Knotens: gemessen, sonst Summe der Kinder */
export function loadOf(node: SiteNode, nodes: readonly SiteNode[], image: ProcessImage): Load {
  const measured = measuredLoad(node, image);
  if (measured) return measured;
  return nodes
    .filter((child) => child.parent === node.id)
    .map((child) => loadOf(child, nodes, image))
    .reduce((sum, load) => ({ w: sum.w + load.w, a: sum.a + load.a }), { w: 0, a: 0 });
}

/**
 * Gemessene Last: Strom aus `currents` (höchste Phase), bei der Wallbox ihr Ladestrom, sonst aus der
 * Leistung geschätzt (Netzanschluss auf 3 Phasen verteilt, alles andere ungünstig auf einer Phase)
 */
function measuredLoad(node: SiteNode, image: ProcessImage): Load | null {
  const w = numberOf(image, node.id, "meter.power@1", "power");
  if (w === null) return chargerLoad(node, image);
  const currents = readingOf(image, node.id, "meter.power@1", "currents")?.value;
  if (Array.isArray(currents) && currents.length > 0) {
    return { w, a: Math.max(...currents.map((value) => Number(value) || 0)) };
  }
  const charger = chargerLoad(node, image);
  if (charger) return { w, a: w > 0 ? charger.a : 0 };
  return { w, a: Math.max(w, 0) / (NOMINAL_VOLTAGE * (node.type === "grid" ? 3 : 1)) };
}

/** Wallbox ohne Leistungsmessung: Strom × 230 V × Phasen, solange sie freigegeben ist */
function chargerLoad(node: SiteNode, image: ProcessImage): Load | null {
  const current = numberOf(image, node.id, "charger@1", "current");
  if (current === null) return null;
  const enabled = readingOf(image, node.id, "charger@1", "enabled")?.value === true;
  const phases = numberOf(image, node.id, "charger.phases@1", "phases") ?? 3;
  const a = enabled ? current : 0;
  return { w: a * NOMINAL_VOLTAGE * phases, a };
}

/**
 * Auslastung jedes Knotens mit Grenze für die Anzeige: Last wie bei den Grenzen (`loadOf`), Ströme
 * L1–L3 nur aus dem eigenen Zähler; `limiting` aus der Zuteilung dieses Zyklus
 */
export function limitLoads(
  nodes: readonly SiteNode[],
  image: ProcessImage,
  limiting: readonly string[],
): LimitLoad[] {
  return nodes.flatMap((node) => {
    const limit = limitOf(node);
    if (!limit) return [];
    const load = loadOf(node, nodes, image);
    const round = (value: number) => Math.round(value * 10) / 10;
    return [
      {
        ...{ node: node.id, ...limit, w: Math.round(load.w), a: round(load.a) },
        ...{ currents: currentsOf(node, image), limiting: limiting.includes(node.id) },
      },
    ];
  });
}

/** Ströme der Phasen aus `meter.power@1` des Knotens, sonst `null` */
function currentsOf(node: SiteNode, image: ProcessImage): number[] | null {
  const currents = readingOf(image, node.id, "meter.power@1", "currents")?.value;
  if (!Array.isArray(currents) || currents.length === 0) return null;
  return currents.map((value) => Number(value) || 0);
}

/** Aktuelle Last eines geregelten Verbrauchers (für `reclaimed`) */
export function consumerLoad(node: SiteNode, image: ProcessImage): Load {
  return measuredLoad(node, image) ?? { w: 0, a: 0 };
}

function negate(load: Load): Load {
  return { w: -load.w, a: -load.a };
}
