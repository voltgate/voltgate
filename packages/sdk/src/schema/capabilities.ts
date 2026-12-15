// Capabilities: versionierte Verträge aus Datenpunkten und Befehlen (Core und Addons)
import Type, { type Static } from "typebox";
import { I18nKey, SETTING_KEY_PATTERN } from "./settings-schema.js";

/** `meter.power@1`; Addon-Capabilities `<addon-id>.<name>@<n>` */
export const CAPABILITY_ID_PATTERN = "^[a-z][a-z0-9-]*(\\.[a-z][a-z0-9-]*)*@[1-9][0-9]{0,2}$";

export const CapabilityId = Type.String({ pattern: CAPABILITY_ID_PATTERN, maxLength: 80 });

export const Unit = Type.Union([
  Type.Literal("W"),
  Type.Literal("Wh"),
  Type.Literal("A"),
  Type.Literal("V"),
  Type.Literal("%"),
  Type.Literal("ct/kWh"),
  Type.Literal("s"),
  Type.Literal("Hz"),
  Type.Literal("°C"),
]);
export type Unit = Static<typeof Unit>;

export const DatapointType = Type.Union([
  Type.Literal("number"),
  Type.Literal("integer"),
  Type.Literal("boolean"),
  Type.Literal("string"),
  Type.Literal("enum"),
  Type.Literal("list"),
  Type.Literal("slots"),
]);
export type DatapointType = Static<typeof DatapointType>;

const DatapointKey = Type.String({ pattern: SETTING_KEY_PATTERN });

/**
 * Datenpunkt oder Argument eines Befehls. `enum` und `integer` erlauben `values`, `list` hat
 * Zahlen (`item`), `slots` sind `[{start, end, <slotKey>}]` mit Zeiten in ms.
 */
export const DatapointDef = Type.Object(
  {
    key: DatapointKey,
    type: DatapointType,
    label: I18nKey,
    unit: Type.Optional(Unit),
    optional: Type.Optional(Type.Boolean()),
    min: Type.Optional(Type.Number()),
    max: Type.Optional(Type.Number()),
    values: Type.Optional(
      Type.Array(Type.Union([Type.String({ maxLength: 40 }), Type.Number()]), {
        minItems: 1,
        maxItems: 20,
      }),
    ),
    item: Type.Optional(Type.Union([Type.Literal("number"), Type.Literal("integer")])),
    slotKey: Type.Optional(DatapointKey),
  },
  { additionalProperties: false },
);
export type DatapointDef = Static<typeof DatapointDef>;

/** Befehl; `confirms` ordnet Datenpunkten das Argument zu, das sie nach dem Befehl melden müssen */
export const CommandDef = Type.Object(
  {
    name: DatapointKey,
    label: I18nKey,
    args: Type.Array(DatapointDef, { maxItems: 5 }),
    confirms: Type.Optional(Type.Record(DatapointKey, DatapointKey)),
  },
  { additionalProperties: false },
);
export type CommandDef = Static<typeof CommandDef>;

export const CapabilityDef = Type.Object(
  {
    id: CapabilityId,
    name: I18nKey,
    datapoints: Type.Array(DatapointDef, { minItems: 1, maxItems: 30 }),
    commands: Type.Optional(Type.Array(CommandDef, { maxItems: 10 })),
  },
  { additionalProperties: false },
);
export type CapabilityDef = Static<typeof CapabilityDef>;

export const Quality = Type.Union([
  Type.Literal("good"),
  Type.Literal("stale"),
  Type.Literal("error"),
]);
export type Quality = Static<typeof Quality>;

/** Wert eines Datenpunkts mit Zeitstempel (Core-Uhr, ms) und Qualität */
export const DatapointEntry = Type.Object({
  device: Type.String(),
  capability: CapabilityId,
  key: Type.String(),
  value: Type.Unknown(),
  unit: Type.Optional(Unit),
  ts: Type.Number(),
  quality: Quality,
});
export type DatapointEntry = Static<typeof DatapointEntry>;
