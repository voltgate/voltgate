// Reine Hilfen der Seite „Haus“: Namen der Etagen, Etagen von oben nach unten, Raumkacheln mit
// Gerätezahl und Leistung, Beschriftung der Zeitzonen, Stromkreise verschachtelt, der Baum der
// Regelung in Zeilen und der Text einer Grenze
import type { Asset, Circuit, Floor, LiveNode, Room, SiteNode } from "@voltgate/sdk/schema";
import { formatValue } from "@voltgate/ui";

import type { Translate } from "../../i18n.js";

export type { Translate };

export interface FloorLabel {
  /** Kurzform: KG, EG, OG, 2. OG … */
  short: string;
  /** Eigener Name, sonst Standardname der Ebene */
  name: string;
}

/** Kurzform und Name einer Etage; eigener Name ersetzt nur den Namen */
export function floorLabel(level: number, name: string | null, t: Translate): FloorLabel {
  const key = level < 0 ? "basement" : level === 0 ? "ground" : level === 1 ? "upper" : "upperN";
  return {
    short: t(`shell.house.floor.${key}Short`, { n: level }),
    name: name ?? t(`shell.house.floor.${key}`, { n: level }),
  };
}

/** Etagen von oben nach unten, wie im Haus */
export function floorsTopDown(floors: readonly Floor[]): Floor[] {
  return [...floors].sort((a, b) => b.level - a.level);
}

export interface RoomTile {
  room: Room;
  /** Geräte im Raum */
  count: number;
  /** Summe der Leistung der Verbraucher im Raum in W, `null` ohne Wert */
  power: number | null;
}

/** Kacheln der Räume einer Etage (`null` = Außen) in ihrer Reihenfolge */
export function roomTiles(
  rooms: readonly Room[],
  floor: string | null,
  assets: readonly Asset[],
  live: readonly LiveNode[],
): RoomTile[] {
  const power = new Map(live.map((node) => [node.id, node.power]));
  return rooms
    .filter((room) => room.floor === floor)
    .sort((a, b) => a.sort - b.sort)
    .map((room) => {
      const inRoom = assets.filter((asset) => asset.room === room.id);
      const consumers = inRoom.filter((asset) => asset.function === "consumer");
      const values = consumers.map((asset) => power.get(asset.id)).filter(isNumber);
      const sum = values.length > 0 ? values.reduce((a, b) => a + b, 0) : null;
      return { room, count: inRoom.length, power: sum };
    });
}

function isNumber(value: number | null | undefined): value is number {
  return typeof value === "number";
}

/**
 * Beschriftung einer Zeitzone: `Europe/Berlin · MESZ (UTC+2)`; ohne eigene Abkürzung nur der
 * Versatz (`Asia/Dubai (UTC+4)`).
 */
export function timezoneLabel(zone: string, locale: string, at: number): string {
  const offset = zonePart(zone, locale, at, "shortOffset").replace(/^GMT/, "UTC");
  const short = zonePart(zone, locale, at, "short");
  const utc = offset === "UTC" ? "UTC+0" : offset;
  return short.startsWith("GMT") || short.startsWith("UTC") || short === ""
    ? `${zone} (${utc})`
    : `${zone} · ${short} (${utc})`;
}

function zonePart(
  zone: string,
  locale: string,
  at: number,
  timeZoneName: "short" | "shortOffset",
): string {
  const parts = new Intl.DateTimeFormat(locale, { timeZone: zone, timeZoneName }).formatToParts(at);
  return parts.find((part) => part.type === "timeZoneName")?.value ?? "";
}

/** Alle Zeitzonen des Browsers; `current` steht immer darin */
export function timezoneOptions(current: string): string[] {
  const zones = Intl.supportedValuesOf("timeZone");
  return zones.includes(current) ? zones : [current, ...zones];
}

/**
 * Vorschlag für die Auswahl: die gespeicherte Zeitzone, außer sie ist nur UTC (Standard eines
 * frischen Systems) und der Browser kennt eine andere; dann die des Browsers.
 */
export function suggestedTimezone(stored: string, browser: string): string {
  return ["UTC", "Etc/UTC", "Etc/GMT"].includes(stored) && browser ? browser : stored;
}

export interface CircuitRow {
  circuit: Circuit;
  /** 0 = direkt am Netz */
  depth: number;
  /** Namen der Geräte im Kreis */
  devices: string[];
}

const bySort = (a: { sort: number }, b: { sort: number }) => a.sort - b.sort;

/** Stromkreise unter ihrem Elternkreis, jeweils nach Reihenfolge */
export function circuitRows(circuits: readonly Circuit[], assets: readonly Asset[]): CircuitRow[] {
  const rows: CircuitRow[] = [];
  const visit = (parent: string | null, depth: number) => {
    for (const circuit of circuits.filter((c) => c.parent === parent).sort(bySort)) {
      const inside = assets.filter((asset) => asset.circuit === circuit.id).sort(bySort);
      rows.push({ circuit, depth, devices: inside.map((asset) => asset.name) });
      visit(circuit.id, depth + 1);
    }
  };
  visit(null, 0);
  return rows;
}

export interface TreeRow {
  depth: number;
  type: SiteNode["type"];
  /** Ein Knoten bzw. die Verbraucher eines Elternknotens */
  names: string[];
  /** Verbraucher direkt am Netz (ohne Stromkreis) */
  unassigned: boolean;
}

/** Baum der Regelung: Knoten einzeln, Verbraucher mit gleichem Elternknoten in einer Zeile dahinter */
export function treeRows(nodes: readonly SiteNode[]): TreeRow[] {
  const root = nodes.find((node) => node.parent === null);
  if (!root) return [];
  const rows: TreeRow[] = [{ depth: 0, type: root.type, names: [root.name], unassigned: false }];
  const visit = (parent: SiteNode, depth: number) => {
    const children = nodes.filter((node) => node.parent === parent.id);
    for (const child of children.filter((node) => node.type !== "consumer")) {
      rows.push({ depth, type: child.type, names: [child.name], unassigned: false });
      visit(child, depth + 1);
    }
    const consumers = children.filter((node) => node.type === "consumer").map((n) => n.name);
    if (consumers.length > 0)
      rows.push({ depth, type: "consumer", names: consumers, unassigned: parent === root });
  };
  visit(root, 1);
  return rows;
}

/** „16 A je Phase · 11,0 kW“, ohne Grenze „ohne Grenze“ */
export function limitText(
  limit: { maxCurrent?: number | null; maxPower?: number | null },
  t: Translate,
  locale: string,
): string {
  const parts: string[] = [];
  if (typeof limit.maxCurrent === "number") {
    const a = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(limit.maxCurrent);
    parts.push(t("shell.house.electric.perPhase", { a }));
  }
  if (typeof limit.maxPower === "number") {
    const power = formatValue(limit.maxPower, "W", locale);
    parts.push(`${power.number} ${power.unit}`);
  }
  return parts.length > 0 ? parts.join(" · ") : t("shell.house.electric.noLimit");
}
