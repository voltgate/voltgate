// Netzladen und Grenzen (→ ADR-015), rein: Welcher Speicher lädt gerade aus dem Netz, welche Grenze auf
// seinem Pfad ist dabei überschritten, wie groß wäre der Spielraum ohne das Netzladen, und ist für den
// Beginn genug Platz. Es zählen nur der Netzanschluss und Stromkreise mit eigenem Zähler: Ohne Zähler
// steckt der Speicher nicht in der gerechneten Last. Den Zustand hält `charge-locks.ts`.
import type { SiteNode } from "@voltgate/sdk/schema";
import {
  hasMeter,
  isOverloaded,
  limitPath,
  loadOf,
  occupy,
  shiftedLoad,
  type Headrooms,
  type Load,
  type StorageShift,
} from "./circuits.js";
import { goodNumberOf, readingOf, type ProcessImage } from "./process-image.js";

/** So lange lädt ein Speicher nach einer Überlastung nicht aus dem Netz (wie `LIMIT_OFF_MS`) */
export const CHARGE_LIMIT_MS = 5 * 60_000;
/** So lange gilt nach dem Ende des Netzladens höchstens noch die Last ohne den Speicher */
export const CHARGE_RELIEF_MS = 60_000;
/** Ab dieser Ladeleistung lädt ein Speicher [W] */
export const CHARGING_MIN_W = 100;

/** Gemeldeter Modus eines Speichers mit Qualität `good`, sonst `null` */
export function reportedMode(image: ProcessImage, id: string): string | null {
  const reading = readingOf(image, id, "battery.control@1", "mode");
  return reading?.quality === "good" && typeof reading.value === "string" ? reading.value : null;
}

/** Ladeleistung je Speicher [W], der gerade aus dem Netz lädt: Modus `charge` und wirklich Leistung */
export function chargingStorages(
  nodes: readonly SiteNode[],
  image: ProcessImage,
): Map<string, number> {
  const charging = new Map<string, number>();
  for (const { id, type } of nodes) {
    if (type !== "storage" || reportedMode(image, id) !== "charge") continue;
    const power = goodNumberOf(image, id, "battery@1", "power");
    if (power !== null && power < -CHARGING_MIN_W) charging.set(id, -power);
  }
  return charging;
}

/** Knoten mit Grenze und eigenem Zähler auf dem Pfad eines Speichers */
export function meteredPath(nodes: readonly SiteNode[], id: string): SiteNode[] {
  const path = limitPath(nodes, id);
  return path.flatMap((each) => nodes.filter((node) => node.id === each && hasMeter(node)));
}

/** Erster überlasteter Knoten je Speicher, der gerade aus dem Netz lädt; nur mit gültiger Messung */
export function overloadedBy(
  charging: Iterable<string>,
  nodes: readonly SiteNode[],
  image: ProcessImage,
): Map<string, string> {
  const overloaded = new Map<string, string>();
  for (const id of charging) {
    const node = meteredPath(nodes, id).find((each) => isOverloaded(each, nodes, image));
    if (node) overloaded.set(id, node.id);
  }
  return overloaded;
}

/** Spielraum, als hätte das Netzladen dieser Speicher schon aufgehört */
export function headroomsWithoutCharge(
  headrooms: Headrooms,
  shifts: ReadonlyMap<string, StorageShift>,
  nodes: readonly SiteNode[],
  image: ProcessImage,
): Headrooms {
  const result: Headrooms = new Map(headrooms);
  const below = new Map([...shifts.keys()].map((id) => [id, meteredPath(nodes, id)]));
  for (const node of new Set([...below.values()].flat())) {
    const own = [...shifts].filter(([id]) => below.get(id)?.includes(node));
    const change = loadChange(node, nodes, image, new Map(own));
    if (change) occupy([node.id], result, change);
  }
  return result;
}

/** Änderung der Last eines Knotens durch andere Speicherleistung; `null` ohne gültige Messung */
function loadChange(
  node: SiteNode,
  nodes: readonly SiteNode[],
  image: ProcessImage,
  shifts: ReadonlyMap<string, StorageShift>,
): Load | null {
  const shifted = shiftedLoad(node, nodes, image, shifts);
  if (!shifted) return null;
  const actual = loadOf(node, nodes, image);
  return { w: shifted.w - actual.w, a: shifted.a - actual.a };
}

/** Speicher, der aus dem Netz laden soll, mit seiner erwarteten Ladeleistung [W] */
export interface ChargeStart {
  id: string;
  powerW: number;
}

/**
 * Speicher ohne Platz für den Beginn des Netzladens und der Knoten, an dem er fehlt. `left` ist der
 * Spielraum nach der Verteilung; die Speicher kommen nacheinander dran, jeder belegt seinen Platz.
 */
export function startsWithoutRoom(
  starts: readonly ChargeStart[],
  left: Headrooms,
  nodes: readonly SiteNode[],
  image: ProcessImage,
): Map<string, string> {
  const rooms: Headrooms = new Map(left);
  const blocked = new Map<string, string>();
  for (const start of starts) {
    const node = noRoomFor(start, rooms, nodes, image);
    if (node !== null) blocked.set(start.id, node);
  }
  return blocked;
}

/**
 * Knoten, an dem für den Beginn kein Platz ist, sonst `null`; dann ist der Platz in `rooms` belegt.
 * Eine Entladung fällt beim Laden weg, PV-Laden zählt schon. Ohne gültige Messung kein Beginn.
 */
function noRoomFor(
  { id, powerW }: ChargeStart,
  rooms: Headrooms,
  nodes: readonly SiteNode[],
  image: ProcessImage,
): string | null {
  const power = goodNumberOf(image, id, "battery@1", "power");
  const added = (node: SiteNode) => {
    if (power === null) return null;
    const shift = { delta: Math.max(0, powerW + power), power: Math.min(power, -powerW) };
    return loadChange(node, nodes, image, new Map([[id, shift]]));
  };
  const changes = meteredPath(nodes, id).map((node) => ({ node: node.id, load: added(node) }));
  const full = changes.find(({ node, load }) => !load || !fits(load, node, rooms));
  if (full) return full.node;
  for (const { node, load } of changes) if (load) occupy([node], rooms, load);
  return null;
}

function fits(load: Load, node: string, rooms: Headrooms): boolean {
  const room = rooms.get(node);
  return !room || (load.w <= room.w && load.a <= room.a);
}
