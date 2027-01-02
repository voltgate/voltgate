// Reine Hilfen der Seite „Haus“: Namen der Etagen, Etagen von oben nach unten, Raumkacheln mit
// Gerätezahl und Leistung, Beschriftung der Zeitzonen, Stromkreise verschachtelt, der Baum der
// Regelung in Zeilen, der Text einer Grenze und die Vergütung für Einspeisung (Text und Eingabe)
import type {
  AddonCategory,
  AddonInfo,
  Asset,
  Circuit,
  DeviceTypeInfo,
  FeedInRate,
  Floor,
  LiveNode,
  MarketplaceDeviceType,
  Room,
  SiteNode,
} from "@voltgate/sdk/schema";
import { feedInPriceAt } from "@voltgate/sdk/view";
import { formatValue } from "@voltgate/ui";
import { ZONES } from "./zones.js";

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

/** Kacheln der Räume einer Etage (`null` = Außen); die Leistung summiert Verbraucher mit gutem Wert */
export function roomTiles(
  rooms: readonly Room[],
  floor: string | null,
  assets: readonly Asset[],
  live: readonly LiveNode[],
): RoomTile[] {
  const good = live.filter((node) => node.quality === "good");
  const power = new Map(good.map((node) => [node.id, node.power]));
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

/** Breite bzw. Länge als Text mit Himmelsrichtung, fünf Stellen: `47,98731° N` */
export function coordinateText(
  value: number,
  axis: "lat" | "lon",
  locale: string,
  t: Translate,
): string {
  const digits = { minimumFractionDigits: 5, maximumFractionDigits: 5 };
  const number = new Intl.NumberFormat(locale, digits).format(Math.abs(value));
  const side = axis === "lat" ? (value < 0 ? "s" : "n") : value < 0 ? "w" : "e";
  return `${number}° ${t(`shell.house.location.hemisphere.${side}`)}`;
}

/**
 * Länder, deren Zonen in der Fläche liegen: Dort gilt die nächstgelegene Zone. Sonst gilt die erste
 * Zone aus `zone.tab` (Hauptzone), damit Freiburg nicht `Europe/Busingen` bekommt.
 */
export const MULTI_ZONE_COUNTRIES: ReadonlySet<string> = new Set([
  ...["us", "ca", "ru", "au", "br", "mx", "ar", "cl", "id", "kz", "mn", "cd", "ec", "pt"],
  ...["es", "cn", "ua", "uz", "my", "ps", "gl", "nz", "fm", "ki", "pf", "pg", "mh", "um", "aq"],
]);

/**
 * Zeitzone für einen Treffer der Adresssuche: Kandidaten sind die Zonen des Landes, die der Browser
 * kennt (auch unter altem Namen, z. B. `Europe/Kiev`); ohne Kandidaten `null`.
 */
export function zoneFor(
  countryCode: string | null,
  lat: number,
  lon: number,
  supported: ReadonlySet<string>,
): string | null {
  const zones = ZONES[countryCode?.toLowerCase() ?? ""] ?? [];
  const candidates = zones.flatMap(([zLat, zLon, zone]) => {
    const known = knownZone(zone, supported);
    return known ? [{ known, distance: greatCircle(lat, lon, zLat, zLon) }] : [];
  });
  if (!MULTI_ZONE_COUNTRIES.has(countryCode?.toLowerCase() ?? "")) {
    return candidates[0]?.known ?? null;
  }
  candidates.sort((a, b) => a.distance - b.distance);
  return candidates[0]?.known ?? null;
}

/** Name der Zone, wie ihn der Browser führt; unbekannte Zonen wirft `Intl` als RangeError */
function knownZone(zone: string, supported: ReadonlySet<string>): string | null {
  if (supported.has(zone)) return zone;
  try {
    const canonical = new Intl.DateTimeFormat("en", { timeZone: zone }).resolvedOptions().timeZone;
    return supported.has(canonical) ? canonical : null;
  } catch (err) {
    if (err instanceof RangeError) return null;
    throw err;
  }
}

/** Großkreis-Abstand (Haversine) in Radiant; genügt zum Vergleichen */
function greatCircle(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad;
  const dLon = (lon2 - lon1) * rad;
  const a =
    Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * Math.asin(Math.min(1, Math.sqrt(a)));
}

export interface LocationUser {
  id: string;
  name: string;
  enabled: boolean;
  categories: AddonCategory[];
}

export interface LocationUsers {
  /** Installierte Addons mit `permissions.location: "read"` */
  addons: LocationUser[];
  /** Kein installiertes Addon liefert Wetter, ein Katalog bietet eines an */
  weatherOffer: boolean;
}

/** Karte „Wer nutzt den Standort?“ aus Addons, Gerätetypen und Angeboten der Kataloge */
export function locationUsers(
  addons: readonly AddonInfo[],
  installedTypes: readonly Pick<DeviceTypeInfo, "provides">[],
  offers: readonly Pick<MarketplaceDeviceType, "provides">[],
): LocationUsers {
  const users = addons
    .filter((addon) => addon.permissions.location === "read")
    .map(({ id, name, enabled, categories }) => ({ id, name, enabled, categories }));
  const weather = (types: readonly Pick<DeviceTypeInfo, "provides">[]) =>
    types.some((type) => type.provides.includes("weather@1"));
  return { addons: users, weatherOffer: !weather(installedTypes) && weather(offers) };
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

/** Vergütung am Tag `day`: „7,70 ct/kWh“, ohne Satz „nicht eingetragen“ */
export function feedInText(
  rates: readonly FeedInRate[],
  day: string,
  t: Translate,
  locale: string,
): string {
  const price = feedInPriceAt(rates, day);
  if (price === null) return t("shell.house.electric.feedInNone");
  const digits = { minimumFractionDigits: 2, maximumFractionDigits: 2 };
  const text = new Intl.NumberFormat(locale, digits).format(price);
  return t("shell.house.electric.feedInPrice", { price: text });
}

/** Höchstzahl an Sätzen (`FeedInBody`) */
export const MAX_FEED_IN = 50;
/** Höchster Satz in ct/kWh (`FeedInRate`) */
export const MAX_FEED_IN_PRICE = 100;

/**
 * Inhalt eines Zahlen- oder Datumsfelds. `badInput`: Im Feld steht etwas, das der Browser nicht lesen
 * kann; `text` ist dann leer, das Feld aber nicht
 */
export interface FeedInField {
  text: string;
  badInput: boolean;
}

/** Satz ab einem Datum; `id` hält die Zeile beim Löschen anderer an ihren Feldern */
export interface FeedInRow {
  id: number;
  from: FeedInField;
  price: FeedInField;
}

/** Eingaben im Dialog: Satz von Anfang an und weitere ab einem Datum */
export interface FeedInDraft {
  start: FeedInField;
  rows: FeedInRow[];
}

const fieldOf = (text: string): FeedInField => ({ text, badInput: false });
const isEmpty = (field: FeedInField) => field.text.trim() === "" && !field.badInput;

/** Preis für die Eingabe: mindestens zwei Nachkommastellen, weitere bleiben erhalten */
function priceField(price: number): FeedInField {
  const fixed = price.toFixed(2);
  return fieldOf(Number(fixed) === price ? fixed : String(price));
}

export function feedInDraft(rates: readonly FeedInRate[]): FeedInDraft {
  const start = rates.find((rate) => rate.from === null);
  const rows = rates.flatMap(({ from, price }, id) =>
    from === null ? [] : [{ id, from: fieldOf(from), price: priceField(price) }],
  );
  return { start: start ? priceField(start.price) : fieldOf(""), rows };
}

/** Sätze für die API oder der i18n-Schlüssel des ersten Fehlers; alles leer = keine Sätze */
export function feedInOf(draft: FeedInDraft): { rates: FeedInRate[] } | { error: string } {
  const fields = [draft.start, ...draft.rows.flatMap((row) => [row.from, row.price])];
  if (fields.every(isEmpty)) return { rates: [] };
  // Ohne Satz von Anfang an lehnt der Core ab
  const start = isEmpty(draft.start) ? [] : [{ from: null, price: draft.start }];
  const rates: FeedInRate[] = [];
  for (const row of [...start, ...draft.rows]) {
    const from = row.from && row.from.text;
    if (from === "") return { error: "shell.house.circuit.feedInDateMissing" };
    if (isEmpty(row.price)) return { error: "shell.house.circuit.feedInPriceMissing" };
    const price = priceOf(row.price);
    if (price === null) return { error: "shell.house.circuit.feedInPriceInvalid" };
    rates.push({ from, price });
  }
  return { rates };
}

/** Preis aus einem Feld; keine Zahl oder außerhalb von 0–100 ct = `null` */
function priceOf({ text, badInput }: FeedInField): number | null {
  const price = Number(text.replace(",", "."));
  const valid = !badInput && text.trim() !== "" && price >= 0 && price <= MAX_FEED_IN_PRICE;
  return valid ? price : null;
}

/** Gleiche Sätze in gleicher Reihenfolge */
export function sameFeedIn(a: readonly FeedInRate[], b: readonly FeedInRate[]): boolean {
  const same = (rate: FeedInRate, other: FeedInRate | undefined) =>
    rate.from === other?.from && rate.price === other.price;
  return a.length === b.length && a.every((rate, index) => same(rate, b[index]));
}
