// Strategien: Prozessabbild für `strategy.evaluate`, Ziele mit Config und die API-Typen
import Type, { type Static } from "typebox";
import { Quality } from "./capabilities.js";
import { ConsumerKind, ConsumerMode, Directive } from "./control.js";
import { StrategyTargetType } from "./manifest.js";
import { SettingsSchema, SettingValues } from "./settings-schema.js";
import { NodeId, NodeType } from "./site.js";

/** Wert eines Datenpunkts im Abbild */
export const ImageReading = Type.Object({
  value: Type.Unknown(),
  quality: Quality,
  ts: Type.Number(),
});
export type ImageReading = Static<typeof ImageReading>;

/** Knoten mit seinen Werten nach `<capability>/<key>`, z. B. `battery@1/soc` */
export const ImageNode = Type.Object({
  id: NodeId,
  type: NodeType,
  name: Type.String(),
  parent: Type.Union([NodeId, Type.Null()]),
  capability: Type.Union([Type.String(), Type.Null()]),
  readings: Type.Record(Type.String(), ImageReading),
  /**
   * Nur Speicher: gespeicherte Einstellungen (`StorageSettings`, roh); lesen über `storageOf`. Fehlt
   * bei Cores vor Plattform-API `1.0.0-beta.64`
   */
  settings: Type.Optional(Type.Record(Type.String(), Type.Unknown())),
});
export type ImageNode = Static<typeof ImageNode>;

/**
 * Wirksame Grenzen einer Wallbox, mit denen die Regelung rechnet: aktuelle Phasen, Mindest- und
 * Höchstleistung in W (inklusive `minPower`/`maxPower` des Verbrauchers)
 */
export const ImageCharger = Type.Object({
  phases: Type.Integer({ minimum: 1, maximum: 3 }),
  minPower: Type.Number({ minimum: 0 }),
  maxPower: Type.Number({ minimum: 0 }),
});
export type ImageCharger = Static<typeof ImageCharger>;

/** Zustand eines geregelten Verbrauchers zu Zyklusbeginn */
export const ImageConsumer = Type.Object({
  id: NodeId,
  kind: ConsumerKind,
  priority: Type.Integer({ minimum: 1 }),
  mode: ConsumerMode,
  on: Type.Union([Type.Boolean(), Type.Null()], {
    description: "Zustand der Regelung (im dry-run virtuell)",
  }),
  power: Type.Union([Type.Number(), Type.Null()]),
  reachable: Type.Boolean(),
  /** Fehlt bei Cores vor `1.0.0-beta.51`; `null` für andere Verbraucher und nicht erreichbare Wallboxen */
  charger: Type.Optional(Type.Union([ImageCharger, Type.Null()])),
});
export type ImageConsumer = Static<typeof ImageConsumer>;

/** Slot einer Zeitreihe (`tariff.prices@1`: `price` in ct/kWh, `forecast.pv@1`: `power` in W) */
export const ImageSlot = Type.Object({
  start: Type.Number(),
  end: Type.Number(),
  value: Type.Number(),
});
export type ImageSlot = Static<typeof ImageSlot>;

/**
 * Schreibgeschützte Teilmenge des Prozessabbilds für Strategien: Knoten mit Werten und Qualität,
 * Tarif und PV-Prognose (erstes Gerät mit der Capability, Slots aufsteigend) und Verbraucher
 */
export const StrategyImage = Type.Object({
  ts: Type.Number(),
  timezone: Type.String({ description: "IANA time zone of the site" }),
  dryRun: Type.Boolean(),
  nodes: Type.Array(ImageNode),
  consumers: Type.Array(ImageConsumer),
  tariff: Type.Union([
    Type.Object({
      slots: Type.Array(ImageSlot),
      currency: Type.Union([Type.String(), Type.Null()]),
    }),
    Type.Null(),
  ]),
  forecast: Type.Union([
    Type.Object({
      slots: Type.Array(ImageSlot),
      remainingToday: Type.Union([Type.Number(), Type.Null()]),
    }),
    Type.Null(),
  ]),
});
export type StrategyImage = Static<typeof StrategyImage>;

/** Aktives Ziel einer Strategie mit Config (Defaults aufgelöst) */
export const StrategyTargetInput = Type.Object({
  node: NodeId,
  type: StrategyTargetType,
  config: SettingValues,
});
export type StrategyTargetInput = Static<typeof StrategyTargetInput>;

export const StrategyEvaluate = Type.Object({
  strategy: Type.String(),
  image: StrategyImage,
  targets: Type.Array(StrategyTargetInput),
  now: Type.Number(),
});
export type StrategyEvaluate = Static<typeof StrategyEvaluate>;

export const StrategyEvaluateResult = Type.Object({
  directives: Type.Array(Type.Unknown(), { maxItems: 500 }),
});
export type StrategyEvaluateResult = Static<typeof StrategyEvaluateResult>;

/** Strategie eines aktiven Addons; `priority` 1 gewinnt bei gleichem Ziel */
export const StrategyInfo = Type.Object({
  key: Type.String({ description: "`<addon>/<strategy>`" }),
  addon: Type.String(),
  id: Type.String(),
  name: Type.String(),
  description: Type.Union([Type.String(), Type.Null()]),
  uses: Type.Array(Type.String()),
  targets: Type.Array(StrategyTargetType),
  config: Type.Object({
    consumer: Type.Optional(SettingsSchema),
    storage: Type.Optional(SettingsSchema),
  }),
  priority: Type.Integer({ minimum: 1 }),
  running: Type.Boolean(),
  enabledTargets: Type.Array(NodeId),
});
export type StrategyInfo = Static<typeof StrategyInfo>;

export const StrategyList = Type.Object({ strategies: Type.Array(StrategyInfo) });
export type StrategyList = Static<typeof StrategyList>;

export const StrategyOrderBody = Type.Object(
  {
    order: Type.Array(Type.String({ maxLength: 100 }), { maxItems: 200, uniqueItems: true }),
  },
  { additionalProperties: false },
);
export type StrategyOrderBody = Static<typeof StrategyOrderBody>;

export const StrategyParams = Type.Object({
  addon: Type.String({ maxLength: 40 }),
  id: Type.String({ maxLength: 40 }),
  node: NodeId,
});
export type StrategyParams = Static<typeof StrategyParams>;

/** Config einer Strategie für einen Knoten; ohne Eintrag `enabled: false` mit Defaults */
export const StrategyTarget = Type.Object({
  addon: Type.String(),
  strategy: Type.String(),
  node: NodeId,
  type: StrategyTargetType,
  enabled: Type.Boolean(),
  config: SettingValues,
  schema: SettingsSchema,
  /** Vorgabe der Strategie für den Knoten im letzten Zyklus */
  directive: Type.Union([Directive, Type.Null()]),
});
export type StrategyTarget = Static<typeof StrategyTarget>;

export const StrategyTargetBody = Type.Object(
  { enabled: Type.Boolean(), config: SettingValues },
  { additionalProperties: false },
);
export type StrategyTargetBody = Static<typeof StrategyTargetBody>;
