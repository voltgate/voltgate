// Grenzen von Stromkreisen und Netzanschluss: Spielraum pro Knoten aus der Messung des Knotens
// bzw. der Summe der Kinder. Die Last der geregelten Verbraucher zählt als frei, weil der Allocator
// sie neu verteilt; jede Zuteilung belegt danach alle Grenzen auf dem Pfad. Ein laufender Verbraucher
// ohne gültige Messung zählt dabei in der Last und als frei mit derselben Schätzung. Hat ein Zähler, aus dem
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

/** Geschätzte Last laufender Verbraucher; gilt nur, wo eine gültige Messung fehlt */
export type Estimates = ReadonlyMap<string, Load>;

const NO_ESTIMATES: Estimates = new Map();

/** Kleinster Spielraum und der Knoten, der ihn setzt */
export interface Bound {
  w: number;
  a: number;
  node: string | null;
}

/** Kleinster Spielraum auf dem Pfad */
export interface Cap extends Bound {
  /** Kleinster Spielraum nur über Knoten mit gültiger Messung */
  measured: Bound;
  /** Erster Knoten auf dem Pfad ohne gültige Messung, unabhängig vom engsten */
  unmeasured: string | null;
}

const NO_BOUND: Bound = { w: Infinity, a: Infinity, node: null };

export const NO_CAP: Cap = { ...NO_BOUND, measured: NO_BOUND, unmeasured: null };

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
  estimates: Estimates = NO_ESTIMATES,
): Headrooms {
  const headrooms: Headrooms = new Map();
  for (const node of nodes) {
    const limit = limitOf(node);
    if (limit) headrooms.set(node.id, roomOf(node, limit, loadOf(node, nodes, image, estimates)));
  }
  for (const [id, load] of reclaimed) occupy(limitPath(nodes, id), headrooms, negate(load));
  return headrooms;
}

function roomOf(node: SiteNode, limit: Limit, load: Load): Headroom {
  return {
    name: node.name,
    w: limit.maxPower === null ? Infinity : limit.maxPower - load.w,
    a: limit.maxCurrent === null ? Infinity : limit.maxCurrent - load.a,
    ...(load.unmeasured && { unmeasured: true }),
  };
}

/** Kleinster Spielraum auf dem Pfad; `unmeasured` setzt jeder Knoten ohne gültige Messung */
export function capOf(path: readonly string[], headrooms: Headrooms): Cap {
  let cap = NO_CAP;
  for (const id of path) {
    const room = headrooms.get(id);
    if (!room) continue;
    const unmeasured = cap.unmeasured ?? (room.unmeasured ? id : null);
    const measured = room.unmeasured ? cap.measured : tightened(cap.measured, room, id);
    cap = { ...tightened(cap, room, id), measured, unmeasured };
  }
  return cap;
}

function tightened({ w, a, node }: Bound, room: Headroom, id: string): Bound {
  const tighter = room.w < w || room.a < a;
  return { w: Math.min(w, room.w), a: Math.min(a, room.a), node: tighter ? id : node };
}

/** Zuteilung belegt alle Grenzen auf dem Pfad */
export function occupy(path: readonly string[], headrooms: Headrooms, load: Load): void {
  for (const id of path) {
    const room = headrooms.get(id);
    if (room) headrooms.set(id, { ...room, w: room.w - load.w, a: room.a - load.a });
  }
}

/**
 * Last eines Knotens: gemessen, sonst geschätzt (laufender Verbraucher ohne gültige Messung), sonst
 * Summe der Kinder (ohne Messung, wenn ein Kind ohne ist)
 */
export function loadOf(
  node: SiteNode,
  nodes: readonly SiteNode[],
  image: ProcessImage,
  estimates: Estimates = NO_ESTIMATES,
): Load {
  const known = knownLoad(node, nodes, image, estimates.get(node.id));
  if (known) return known;
  return nodes
    .filter((child) => child.parent === node.id)
    .map((child) => loadOf(child, nodes, image, estimates))
    .reduce(addLoads, { w: 0, a: 0 });
}

/** Gültige Messung vor der Schätzung; eine ungültige macht den Knoten weiter „ohne Messung“ */
function knownLoad(
  node: SiteNode,
  nodes: readonly SiteNode[],
  image: ProcessImage,
  estimate: Load | undefined,
): Load | null {
  const measured = measuredLoad(node, nodes, image);
  if (!estimate || (measured && !measured.unmeasured)) return measured;
  return measured ? { ...estimate, unmeasured: true } : estimate;
}

function addLoads(sum: Load, load: Load): Load {
  const unmeasured = sum.unmeasured === true || load.unmeasured === true;
  return { w: sum.w + load.w, a: sum.a + load.a, ...(unmeasured && { unmeasured }) };
}

/**
 * Gemessene Last: Strom aus `currents` (höchste Phase), bei der Wallbox ihr Ladestrom, sonst aus der
 * Leistung geschätzt, ungünstig auf einer Phase. Am Netzanschluss zählt dabei eine dreiphasig ladende
 * Wallbox auf drei Phasen, der Rest auf einer.
 * Ein Zähler ohne Wert mit Qualität `good` macht die Last „ohne Messung“.
 */
function measuredLoad(
  node: SiteNode,
  nodes: readonly SiteNode[],
  image: ProcessImage,
): Load | null {
  const reading = readingOf(image, node.id, "meter.power@1", "power");
  const w = typeof reading?.value === "number" ? reading.value : null;
  if (w === null) return missingMeter(node, chargerLoad(node, image));
  const load = powerLoad(node, nodes, image, w);
  return reading?.quality === "good" ? load : { ...load, unmeasured: true };
}

/** Knoten mit Zähler, aber ohne Wert: „ohne Messung“; sonst die Wallbox bzw. `null` */
function missingMeter(node: SiteNode, charger: Load | null): Load | null {
  const meter = node.device !== undefined && node.capability === "meter.power@1";
  return meter ? { ...(charger ?? { w: 0, a: 0 }), unmeasured: true } : charger;
}

function powerLoad(
  node: SiteNode,
  nodes: readonly SiteNode[],
  image: ProcessImage,
  w: number,
): Load {
  const currents = readingOf(image, node.id, "meter.power@1", "currents")?.value;
  if (Array.isArray(currents) && currents.length > 0) {
    return { w, a: Math.max(...currents.map((value) => Number(value) || 0)) };
  }
  const charger = chargerLoad(node, image);
  if (charger) return { w, a: w > 0 ? charger.a : 0 };
  // Wallbox auf drei Phasen, der Rest ungünstig auf einer; PV kann einen Teil der Wallbox decken
  const total = Math.max(w, 0);
  const chargers = node.type === "grid" ? threePhaseChargerPower(nodes, image) : 0;
  const threePhase = Math.min(chargers, total);
  return { w, a: threePhase / (3 * NOMINAL_VOLTAGE) + (total - threePhase) / NOMINAL_VOLTAGE };
}

/** Leistung der dreiphasig ladenden Wallboxen: gemessen, sonst aus ihrem Strom */
function threePhaseChargerPower(nodes: readonly SiteNode[], image: ProcessImage): number {
  return nodes
    .filter((node) => threePhaseCharger(node, image))
    .map((node) => {
      const reading = readingOf(image, node.id, "meter.power@1", "power");
      const measured = reading?.quality === "good" && typeof reading.value === "number";
      return measured ? Number(reading.value) : (chargerLoad(node, image)?.w ?? 0);
    })
    .reduce((sum, w) => sum + Math.max(w, 0), 0);
}

/** Status einer Wallbox, die nicht lädt, auch wenn sie freigegeben ist: ohne Auto bzw. Auto voll */
export function isRestingStatus(status: unknown): boolean {
  return status === "idle" || status === "complete";
}

/** Wallbox ohne Auto bzw. mit vollem Auto; nur mit Qualität `good` */
export function isResting(node: SiteNode, image: ProcessImage): boolean {
  const status = readingOf(image, node.id, "charger@1", "status");
  return status?.quality === "good" && isRestingStatus(status.value);
}

/**
 * Wallbox ohne Leistungsmessung: Strom × 230 V × Phasen, solange sie freigegeben ist; ohne Auto
 * und mit vollem Auto `null`, dann zählt nur, was gemessen ist
 */
function chargerLoad(node: SiteNode, image: ProcessImage): Load | null {
  const current = numberOf(image, node.id, "charger@1", "current");
  if (current === null || isResting(node, image)) return null;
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
  estimates: Estimates = NO_ESTIMATES,
): LimitLoad[] {
  return nodes.flatMap((node) => {
    const limit = limitOf(node);
    if (!limit) return [];
    const load = loadOf(node, nodes, image, estimates);
    return [
      {
        ...{ node: node.id, ...limit, w: Math.round(load.w), a: round(load.a) },
        ...{ ...displayCurrents(node, nodes, image), limiting: limiting.includes(node.id) },
      },
    ];
  });
}

/** Ströme L1–L3 für die Anzeige: vom eigenen Zähler, sonst aus den Geräten abgeleitet */
function displayCurrents(node: SiteNode, nodes: readonly SiteNode[], image: ProcessImage) {
  const own = currentsOf(node, image);
  // Ein eigener Zähler ohne Phasenwerte misst mehr als die Geräte: dann nichts ableiten
  const derived = measuredLoad(node, nodes, image) ? null : derivedCurrents(node, nodes, image);
  const currents = own ?? derived;
  return { currents, estimated: !own && currents !== null };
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
  const measured = measuredLoad(node, nodes, image);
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

/** Aktuelle Last eines geregelten Verbrauchers (für `reclaimed`): gemessen, sonst geschätzt, sonst 0 */
export function consumerLoad(node: SiteNode, image: ProcessImage, estimate?: Load): Load {
  const load = measuredLoad(node, [node], image);
  return load && !load.unmeasured ? load : (estimate ?? { w: 0, a: 0 });
}

function negate(load: Load): Load {
  return { w: -load.w, a: -load.a };
}
