// Grenzen von Stromkreisen und Netzanschluss: Spielraum pro Knoten aus der Messung des Knotens
// bzw. der Summe der Kinder. Die Last der geregelten Verbraucher zählt als frei, weil der Allocator
// sie neu verteilt; jede Zuteilung belegt danach alle Grenzen auf dem Pfad. Hat ein Zähler, aus dem
// die Last entsteht, keinen Wert mit Qualität `good`, gilt die Grenze als „ohne Messung“ (→ ADR-015).
import { NOMINAL_VOLTAGE, type LimitLoad, type SiteNode } from "@voltgate/sdk/schema";
import { numberOf, readingOf, type ProcessImage } from "./process-image.js";

/** Leistung [W] und Strom pro Phase [A] */
export interface Load {
  w: number;
  a: number;
  /** Ein Zähler, aus dem die Last entsteht, hat keinen Wert mit Qualität `good` */
  unmeasured?: boolean;
}

/** Freier Spielraum; `Infinity` ohne Grenze */
export interface Headroom {
  name: string;
  w: number;
  a: number;
  /** Last des Knotens ohne gültige Messung */
  unmeasured?: boolean;
}

export type Headrooms = Map<string, Headroom>;

/** Kleinster Spielraum auf dem Pfad und der Knoten, der ihn setzt */
export interface Cap {
  w: number;
  a: number;
  node: string | null;
  /** Erster Knoten auf dem Pfad ohne gültige Messung, unabhängig vom engsten */
  unmeasured: string | null;
}

export const NO_CAP: Cap = { w: Infinity, a: Infinity, node: null, unmeasured: null };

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
      ...(load.unmeasured && { unmeasured: true }),
    });
  }
  for (const [id, load] of reclaimed) occupy(limitPath(nodes, id), headrooms, negate(load));
  return headrooms;
}

/** Kleinster Spielraum auf dem Pfad; `unmeasured` setzt jeder Knoten ohne gültige Messung */
export function capOf(path: readonly string[], headrooms: Headrooms): Cap {
  let cap = NO_CAP;
  for (const id of path) {
    const room = headrooms.get(id);
    if (!room) continue;
    const unmeasured = cap.unmeasured ?? (room.unmeasured ? id : null);
    const tighter = room.w < cap.w || room.a < cap.a;
    const bounds = tighter
      ? { w: Math.min(cap.w, room.w), a: Math.min(cap.a, room.a), node: id }
      : cap;
    cap = { ...bounds, unmeasured };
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

/** Last eines Knotens: gemessen, sonst Summe der Kinder (ohne Messung, wenn ein Kind ohne ist) */
export function loadOf(node: SiteNode, nodes: readonly SiteNode[], image: ProcessImage): Load {
  const measured = measuredLoad(node, image);
  if (measured) return measured;
  return nodes
    .filter((child) => child.parent === node.id)
    .map((child) => loadOf(child, nodes, image))
    .reduce(addLoads, { w: 0, a: 0 });
}

function addLoads(sum: Load, load: Load): Load {
  const unmeasured = sum.unmeasured === true || load.unmeasured === true;
  return { w: sum.w + load.w, a: sum.a + load.a, ...(unmeasured && { unmeasured }) };
}

/**
 * Gemessene Last: Strom aus `currents` (höchste Phase), bei der Wallbox ihr Ladestrom, sonst aus der
 * Leistung geschätzt (Netzanschluss auf 3 Phasen verteilt, alles andere ungünstig auf einer Phase).
 * Ein Zähler ohne Wert mit Qualität `good` macht die Last „ohne Messung“.
 */
function measuredLoad(node: SiteNode, image: ProcessImage): Load | null {
  const reading = readingOf(image, node.id, "meter.power@1", "power");
  const w = typeof reading?.value === "number" ? reading.value : null;
  if (w === null) return missingMeter(node, chargerLoad(node, image));
  const load = powerLoad(node, image, w);
  return reading?.quality === "good" ? load : { ...load, unmeasured: true };
}

/** Knoten mit Zähler, aber ohne Wert: „ohne Messung“; sonst die Wallbox bzw. `null` */
function missingMeter(node: SiteNode, charger: Load | null): Load | null {
  const meter = node.device !== undefined && node.capability === "meter.power@1";
  return meter ? { ...(charger ?? { w: 0, a: 0 }), unmeasured: true } : charger;
}

function powerLoad(node: SiteNode, image: ProcessImage, w: number): Load {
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

const round = (value: number) => Math.round(value * 10) / 10;

/**
 * Auslastung jedes Knotens mit Grenze für die Anzeige: Last wie bei den Grenzen (`loadOf`), Ströme
 * L1–L3 aus dem eigenen Zähler, ohne Zähler aus den Geräten abgeleitet (`estimated`); `limiting` aus der
 * Zuteilung dieses Zyklus. Die Regelung selbst rechnet weiter mit `loadOf`.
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
    const own = currentsOf(node, image);
    // Ein eigener Zähler ohne Phasenwerte misst mehr als die Geräte: dann nichts ableiten
    const derived = measuredLoad(node, image) ? null : derivedCurrents(node, nodes, image);
    const currents = own ?? derived;
    return [
      {
        ...{ node: node.id, ...limit, w: Math.round(load.w), a: round(load.a) },
        ...{ currents, estimated: !own && currents !== null, limiting: limiting.includes(node.id) },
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

/** Ströme je Phase aus Geräten mit bekannter Phase, dazu Strom ohne bekannte Phase [A] */
interface PhaseParts {
  phased: number[][];
  loose: number;
}

const NO_PARTS: PhaseParts = { phased: [], loose: 0 };

/**
 * Ströme L1–L3 eines Knotens ohne eigenen Zähler aus seinen Geräten: Phasenwerte summiert, Strom
 * ohne bekannte Phase ungünstig auf der höchsten Phase. Ohne ein Gerät mit Phasenwerten `null`.
 */
function derivedCurrents(
  node: SiteNode,
  nodes: readonly SiteNode[],
  image: ProcessImage,
): number[] | null {
  const parts = childParts(node, nodes, image);
  if (parts.phased.length === 0) return null;
  const length = Math.max(...parts.phased.map((each) => each.length));
  const sums = Array.from({ length }, (_, index) =>
    parts.phased.reduce((sum, each) => sum + Math.max(each[index] ?? 0, 0), 0),
  );
  sums[sums.indexOf(Math.max(...sums))] += parts.loose;
  return sums.map(round);
}

function childParts(node: SiteNode, nodes: readonly SiteNode[], image: ProcessImage): PhaseParts {
  return nodes
    .filter((child) => child.parent === node.id)
    .map((child) => phaseParts(child, nodes, image))
    .reduce(
      (sum, part) => ({
        phased: [...sum.phased, ...part.phased],
        loose: sum.loose + part.loose,
      }),
      NO_PARTS,
    );
}

/** Wie `loadOf`: Messung des Knotens vor der Summe der Kinder */
function phaseParts(node: SiteNode, nodes: readonly SiteNode[], image: ProcessImage): PhaseParts {
  const own = currentsOf(node, image);
  if (own) return { phased: [own], loose: 0 };
  const measured = measuredLoad(node, image);
  if (!measured) return childParts(node, nodes, image);
  const a = Math.max(measured.a, 0);
  return threePhaseCharger(node, image)
    ? { phased: [[a, a, a]], loose: 0 }
    : { phased: [], loose: a };
}

/** Wallbox, die auf drei Phasen lädt: ihr Strom liegt auf jeder Phase */
function threePhaseCharger(node: SiteNode, image: ProcessImage): boolean {
  if (numberOf(image, node.id, "charger@1", "current") === null) return false;
  return (numberOf(image, node.id, "charger.phases@1", "phases") ?? 3) >= 3;
}

/** Aktuelle Last eines geregelten Verbrauchers (für `reclaimed`); ohne gültige Messung 0 */
export function consumerLoad(node: SiteNode, image: ProcessImage): Load {
  const load = measuredLoad(node, image);
  return !load || load.unmeasured ? { w: 0, a: 0 } : load;
}

function negate(load: Load): Load {
  return { w: -load.w, a: -load.a };
}
