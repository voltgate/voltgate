// Anlagenbaum: Netz als Wurzel, darunter Erzeuger, Speicher, Verbraucher, Messpunkte und Stromkreise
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

/** Speicher: unterhalb von `priorityUntilSoc` [%] (Standard 50) hat die Batterie Vorrang */
export const StorageSettings = Type.Object(
  { priorityUntilSoc: Type.Optional(Type.Number({ minimum: 0, maximum: 100 })) },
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

/** Ganzer Baum; `version` steigt bei jedem Speichern (optimistisches Sperren) */
export const Site = Type.Object({
  version: Type.Integer({ minimum: 0 }),
  nodes: Type.Array(SiteNode, { maxItems: 200 }),
});
export type Site = Static<typeof Site>;

/** Speichern verlangt die Version, auf der die Änderung beruht */
export const SitePutBody = Type.Object(
  { version: Type.Integer({ minimum: 0 }), nodes: Type.Array(SiteNode, { maxItems: 200 }) },
  { additionalProperties: false },
);
export type SitePutBody = Static<typeof SitePutBody>;

/** Fehler eines Knotens in `details.issues` von `site-invalid` */
export const SiteIssue = Type.Object({
  node: Type.String(),
  field: Type.String(),
  code: Type.String(),
});
export type SiteIssue = Static<typeof SiteIssue>;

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

/** Werte der Anlage; `home` = Netz + PV + Batterie − Summe der Verbraucher */
export const SiteLive = Type.Object({
  ts: Type.Number(),
  home: Type.Union([Type.Number(), Type.Null()]),
  nodes: Type.Array(LiveNode),
});
export type SiteLive = Static<typeof SiteLive>;
