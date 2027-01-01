// Anlagenbaum: Netz als Wurzel, darunter Erzeuger, Speicher, Verbraucher, Messpunkte und Stromkreise.
// Der Core leitet ihn aus Geräten (`asset.ts`) und Stromkreisen (`house.ts`) ab.
import Type, { type Static } from "typebox";
import { CapabilityId, Quality } from "./capabilities.js";

/** Kennung eines Knotens: Kleinbuchstaben, Ziffern und `-` */
export const NODE_ID_PATTERN = "^[a-z0-9][a-z0-9-]{0,62}$";
export const NodeId = Type.String({ pattern: NODE_ID_PATTERN });

export const NodeType = Type.Union([
  Type.Literal("grid"),
  Type.Literal("producer"),
  Type.Literal("storage"),
  Type.Literal("consumer"),
  Type.Literal("measurement"),
  Type.Literal("circuit"),
]);
export type NodeType = Static<typeof NodeType>;

/** Grenzen eines Stromkreises bzw. des Netzanschlusses (Hauptsicherung) */
export const CircuitSettings = Type.Object(
  {
    maxCurrent: Type.Optional(Type.Number({ exclusiveMinimum: 0, maximum: 1000 })),
    maxPower: Type.Optional(Type.Number({ exclusiveMinimum: 0, maximum: 1_000_000 })),
  },
  { additionalProperties: false },
);
export type CircuitSettings = Static<typeof CircuitSettings>;

/**
 * Speicher: unterhalb von `priorityUntilSoc` [%] (Standard 50) hat die Batterie Vorrang; solange ein
 * Verbraucher aus `holdWhile` läuft, hält der Core den Speicher (→ ADR-039); mit `keepReserve` lädt er
 * ihn unter der Reserve aus dem Netz nach (→ ADR-015). Kapazität, Reserve und Ladeleistung sind Eigenschaften des Speichers für Strategien (`storageOf` im SDK). Prüfung und
 * Formular über `STORAGE_SETTINGS_SCHEMA`.
 */
export const StorageSettings = Type.Object(
  {
    priorityUntilSoc: Type.Optional(Type.Number({ minimum: 0, maximum: 100 })),
    holdWhile: Type.Optional(Type.Array(NodeId, { maxItems: 100, uniqueItems: true })),
    /** Nutzbare Kapazität [kWh]; ohne Feld `battery@1/capacity` */
    capacity: Type.Optional(Type.Number({ minimum: 0.5, maximum: 500 })),
    /** Entladegrenze [%]; ohne Feld `battery@1/reserveSoc`, sonst 10 */
    reserveSoc: Type.Optional(Type.Number({ minimum: 0, maximum: 90 })),
    /** Reserve aus dem Netz halten (Standard aus) */
    keepReserve: Type.Optional(Type.Boolean()),
    /** Ladeleistung aus dem Netz [W], Startwert bis zum gelernten Wert (Standard 3000) */
    chargePower: Type.Optional(Type.Number({ minimum: 100, maximum: 50_000 })),
    /** Phasen des Netzanschlusses; ohne Feld `battery@1/phases`, sonst 1 */
    phases: Type.Optional(Type.Union([Type.Literal("1"), Type.Literal("3")])),
  },
  { additionalProperties: false },
);
export type StorageSettings = Static<typeof StorageSettings>;

export const SiteNode = Type.Object(
  {
    id: NodeId,
    type: NodeType,
    name: Type.String({ minLength: 1, maxLength: 80 }),
    /** `null` nur beim Netz (Wurzel) */
    parent: Type.Union([NodeId, Type.Null()]),
    device: Type.Optional(Type.String({ maxLength: 63 })),
    capability: Type.Optional(CapabilityId),
    settings: Type.Record(Type.String(), Type.Unknown()),
  },
  { additionalProperties: false },
);
export type SiteNode = Static<typeof SiteNode>;

/** Abgeleiteter Baum aus Geräten, Stromkreisen und Netzgrenzen (nur lesen) */
export const Site = Type.Object({
  nodes: Type.Array(SiteNode),
});
export type Site = Static<typeof Site>;

/** Aktueller Wert eines Knotens; Leistung mit Vorzeichen laut docs/capabilities.md */
export const LiveNode = Type.Object({
  id: NodeId,
  type: NodeType,
  name: Type.String(),
  parent: Type.Union([NodeId, Type.Null()]),
  power: Type.Union([Type.Number(), Type.Null()]),
  soc: Type.Optional(Type.Union([Type.Number(), Type.Null()])),
  quality: Type.Union([Quality, Type.Null()]),
});
export type LiveNode = Static<typeof LiveNode>;

/**
 * Werte der Anlage; `home` = Netz + PV + Batterie − Summe der Verbraucher mit gutem Wert (die übrigen
 * stecken im Haus). `null`, solange Netz, ein Erzeuger oder ein Speicher keinen guten Wert hat; ein
 * Erzeuger, der unter 50 W ausfällt, zählt als 0 W (`liveHome` im SDK).
 */
export const SiteLive = Type.Object({
  ts: Type.Number(),
  home: Type.Union([Type.Number(), Type.Null()]),
  nodes: Type.Array(LiveNode),
});
export type SiteLive = Static<typeof SiteLive>;
