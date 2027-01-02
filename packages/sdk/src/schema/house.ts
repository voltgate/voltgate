// Haus: Etagen, Räume, Stromkreise, Grenzen des Netzanschlusses und Vergütung für Einspeisung
// (REST /api/v1/house)
import Type, { type Static } from "typebox";
import { Day } from "./history.js";
import { CircuitSettings, NodeId } from "./site.js";

/** Symbole für Räume; feste Auswahl aus `VIEW_ICON_NAMES` (einzige Stelle, Shell und Core lesen sie) */
export const ROOM_ICONS = [
  "home",
  "bolt",
  "washer",
  "box",
  "dish",
  "lamp",
  "monitor",
  "door",
  "drop",
  "moon",
  "star",
  "car",
  "sun",
  "fan",
  "flame",
  "snow",
  "thermo",
  "stairs",
] as const;
export type RoomIcon = (typeof ROOM_ICONS)[number];

export const RoomIconName = Type.Enum([...ROOM_ICONS]);

/** Kennung einer Etage aus ihrer Ebene: `kg` (−1), `eg` (0), `og` (1), `og2` (2) … */
export const FloorId = Type.String({ pattern: "^(kg|eg|og[0-9]*)$" });

export const Floor = Type.Object({
  id: FloorId,
  /** −1 = Keller, 0 = Erdgeschoss, 1 = Obergeschoss … */
  level: Type.Integer({ minimum: -1 }),
  name: Type.Union([Type.String(), Type.Null()], {
    description: "Eigener Name; `null` = Standardname der Ebene",
  }),
});
export type Floor = Static<typeof Floor>;

export const FloorList = Type.Object({ floors: Type.Array(Floor) });
export type FloorList = Static<typeof FloorList>;

export const Room = Type.Object({
  id: NodeId,
  name: Type.String(),
  floor: Type.Union([FloorId, Type.Null()], { description: "`null` = Außen" }),
  icon: Type.String(),
  sort: Type.Integer(),
});
export type Room = Static<typeof Room>;

export const Circuit = Type.Object({
  id: NodeId,
  name: Type.String(),
  parent: Type.Union([NodeId, Type.Null()], { description: "`null` = direkt am Netz" }),
  maxCurrent: Type.Union([Type.Number(), Type.Null()]),
  maxPower: Type.Union([Type.Number(), Type.Null()]),
  meter: Type.Union([NodeId, Type.Null()], { description: "Messpunkt-Gerät als Zähler" }),
  sort: Type.Integer(),
});
export type Circuit = Static<typeof Circuit>;

/** Grenzen des Netzanschlusses (Hauptsicherung) */
export const GridLimits = CircuitSettings;
export type GridLimits = CircuitSettings;

/** Vergütung des Netzbetreibers ab einem Tag; `from: null` = von Anfang an */
export const FeedInRate = Type.Object(
  {
    from: Type.Union([Day, Type.Null()], {
      description: "Gilt ab Beginn dieses Tages in der Zeitzone des Hauses; `null` = von Anfang an",
    }),
    price: Type.Number({ minimum: 0, maximum: 100, description: "[ct/kWh]" }),
  },
  { additionalProperties: false },
);
export type FeedInRate = Static<typeof FeedInRate>;

/** Alle Sätze; eine leere Liste heißt: keine Vergütung eingetragen */
export const FeedInBody = Type.Object(
  { rates: Type.Array(FeedInRate, { maxItems: 50 }) },
  { additionalProperties: false },
);
export type FeedInBody = Static<typeof FeedInBody>;

export const HouseInfo = Type.Object({
  floors: Type.Array(Floor),
  rooms: Type.Array(Room),
  circuits: Type.Array(Circuit),
  grid: GridLimits,
  feedIn: Type.Optional(
    Type.Array(FeedInRate, {
      description: "Vergütung für Einspeisung, aufsteigend nach `from`; leer = nicht eingetragen",
    }),
  ),
});
export type HouseInfo = Static<typeof HouseInfo>;

/** Anzahl der Etagen samt Keller; „unterste ist Keller“ = es gibt die Ebene −1 */
export const FloorsBody = Type.Object(
  { count: Type.Integer({ minimum: 1, maximum: 20 }), basement: Type.Boolean() },
  { additionalProperties: false },
);
export type FloorsBody = Static<typeof FloorsBody>;

export const FloorNameBody = Type.Object(
  { name: Type.Union([Type.String({ minLength: 1, maxLength: 40 }), Type.Null()]) },
  { additionalProperties: false },
);
export type FloorNameBody = Static<typeof FloorNameBody>;

export const FloorParams = Type.Object({ id: FloorId });
export type FloorParams = Static<typeof FloorParams>;

export const RoomBody = Type.Object(
  {
    name: Type.String({ minLength: 1, maxLength: 40 }),
    floor: Type.Union([FloorId, Type.Null()]),
    icon: RoomIconName,
  },
  { additionalProperties: false },
);
export type RoomBody = Static<typeof RoomBody>;

const Limit = (maximum: number) =>
  Type.Union([Type.Number({ exclusiveMinimum: 0, maximum }), Type.Null()]);

export const CircuitBody = Type.Object(
  {
    name: Type.String({ minLength: 1, maxLength: 80 }),
    parent: Type.Union([NodeId, Type.Null()]),
    maxCurrent: Limit(1000),
    maxPower: Limit(1_000_000),
    meter: Type.Union([NodeId, Type.Null()]),
  },
  { additionalProperties: false },
);
export type CircuitBody = Static<typeof CircuitBody>;

export const HouseParams = Type.Object({ id: NodeId });
export type HouseParams = Static<typeof HouseParams>;

/** Adresssuche über den Core (Geocoding); die Adresse geht nur im Body, nie in der URL */
export const GeocodeBody = Type.Object(
  { q: Type.String({ minLength: 3, maxLength: 200 }) },
  { additionalProperties: false },
);
export type GeocodeBody = Static<typeof GeocodeBody>;

export const GeocodeHit = Type.Object({
  label: Type.String({ maxLength: 200 }),
  lat: Type.Number({ minimum: -90, maximum: 90 }),
  lon: Type.Number({ minimum: -180, maximum: 180 }),
  countryCode: Type.Union([Type.String(), Type.Null()], {
    description: "ISO-3166-Ländercode in Kleinbuchstaben",
  }),
});
export type GeocodeHit = Static<typeof GeocodeHit>;

export const GeocodeResult = Type.Object({ results: Type.Array(GeocodeHit, { maxItems: 5 }) });
export type GeocodeResult = Static<typeof GeocodeResult>;

/** Eingerichtete Dienste für Haus › Standort (aus config.json) */
export const LocationServices = Type.Object({
  geocode: Type.Boolean({ description: "Adresssuche eingerichtet" }),
  tileUrl: Type.Union([Type.String(), Type.Null()], {
    description: "Vorlage der Kartenkacheln mit {z}, {x} und {y}; null = keine Karte",
  }),
});
export type LocationServices = Static<typeof LocationServices>;
