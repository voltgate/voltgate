// Settings-Schema (Manifest `settings`, Gerätetyp `config`): Feldtypen, Gruppen, Sichtbarkeit
import Type, { type Static } from "typebox";

/** Schlüssel eines Felds oder einer Gruppe */
export const SETTING_KEY_PATTERN = "^[a-zA-Z][a-zA-Z0-9_]{0,39}$";

/** Höchstzahl an Feldern pro Schema */
export const MAX_SETTING_FIELDS = 100;

/** i18n-Schlüssel mit Namensraum, z. B. `hello-worker.settings.greeting` */
export const I18nKey = Type.String({
  pattern: "^[a-z][a-z0-9-]*(\\.[A-Za-z0-9_-]+)+$",
  maxLength: 200,
  description: "i18n key with namespace, e.g. `<addon-id>.settings.host`",
});
export type I18nKey = Static<typeof I18nKey>;

const SettingKey = Type.String({ pattern: SETTING_KEY_PATTERN });
const Scalar = Type.Union([Type.String(), Type.Number(), Type.Boolean()]);

/** Feld nur sichtbar, wenn `field` gleich `equals` ist bzw. in `in` liegt (ohne beides: gesetzt) */
export const VisibleIf = Type.Object(
  {
    field: SettingKey,
    equals: Type.Optional(Scalar),
    in: Type.Optional(Type.Array(Scalar, { minItems: 1, maxItems: 50 })),
  },
  { additionalProperties: false },
);
export type VisibleIf = Static<typeof VisibleIf>;

/** Gemeinsame Eigenschaften aller Feldtypen */
const common = {
  key: SettingKey,
  label: I18nKey,
  help: Type.Optional(I18nKey),
  group: Type.Optional(SettingKey),
  advanced: Type.Optional(Type.Boolean({ description: "Shown collapsed under “Advanced”" })),
  required: Type.Optional(Type.Boolean()),
  visibleIf: Type.Optional(VisibleIf),
};

const Bound = Type.Optional(Type.Number());

/**
 * Zufälliger Wert, den das Formular in ein leeres Feld einträgt und auf Knopfdruck neu erzeugt:
 * übersetztes `prefix` plus `length` Zeichen aus a–z und 0–9 (z. B. ein ntfy-Thema)
 */
export const GenerateOption = Type.Object(
  {
    prefix: Type.Optional(I18nKey),
    length: Type.Integer({ minimum: 8, maximum: 32 }),
  },
  { additionalProperties: false },
);
export type GenerateOption = Static<typeof GenerateOption>;

export const StringField = Type.Object(
  {
    type: Type.Literal("string"),
    ...common,
    default: Type.Optional(Type.String()),
    minLength: Type.Optional(Type.Integer({ minimum: 0 })),
    maxLength: Type.Optional(Type.Integer({ minimum: 1, maximum: 10_000 })),
    pattern: Type.Optional(Type.String({ maxLength: 200 })),
    generate: Type.Optional(GenerateOption),
  },
  { additionalProperties: false },
);

export const NumberField = Type.Object(
  {
    type: Type.Literal("number"),
    ...common,
    default: Type.Optional(Type.Number()),
    unit: Type.Optional(Type.String({ maxLength: 16 })),
    min: Bound,
    max: Bound,
    step: Type.Optional(Type.Number({ exclusiveMinimum: 0 })),
  },
  { additionalProperties: false },
);

/**
 * Ja/Nein; `display: "chip"` zeigt einen Chip statt eines Schalters, aufeinanderfolgende Chips
 * stehen in einer Zeile (z. B. Wochentage)
 */
export const BooleanField = Type.Object(
  {
    type: Type.Literal("boolean"),
    ...common,
    default: Type.Optional(Type.Boolean()),
    display: Type.Optional(Type.Literal("chip")),
  },
  { additionalProperties: false },
);

export const SelectOption = Type.Object(
  { value: Type.String({ minLength: 1, maxLength: 40 }), label: I18nKey },
  { additionalProperties: false },
);

export const SelectField = Type.Object(
  {
    type: Type.Literal("select"),
    ...common,
    options: Type.Array(SelectOption, { minItems: 1, maxItems: 50 }),
    default: Type.Optional(Type.String()),
  },
  { additionalProperties: false },
);

/** Wird verschlüsselt gespeichert und in API-Antworten als `{"set": true}` maskiert */
export const SecretField = Type.Object(
  { type: Type.Literal("secret"), ...common },
  { additionalProperties: false },
);

/** Hostname, IPv4 oder IPv6 ohne Schema und Port */
export const HostField = Type.Object(
  { type: Type.Literal("host"), ...common, default: Type.Optional(Type.String()) },
  { additionalProperties: false },
);

/** Dauer in Sekunden */
export const DurationField = Type.Object(
  {
    type: Type.Literal("duration"),
    ...common,
    default: Type.Optional(Type.Number()),
    min: Bound,
    max: Bound,
  },
  { additionalProperties: false },
);

export const ListItemType = Type.Union([
  Type.Literal("string"),
  Type.Literal("number"),
  Type.Literal("host"),
]);

export const ListField = Type.Object(
  {
    type: Type.Literal("list"),
    ...common,
    item: ListItemType,
    default: Type.Optional(Type.Array(Type.Union([Type.String(), Type.Number()]))),
    maxItems: Type.Optional(Type.Integer({ minimum: 1, maximum: 100 })),
  },
  { additionalProperties: false },
);

/** Verweis auf ein Gerät mit der geforderten Capability (Wert: Geräte-ID; ab Phase 3 befüllt) */
export const DeviceRefField = Type.Object(
  {
    type: Type.Literal("deviceRef"),
    ...common,
    capability: Type.String({ pattern: "^[a-z][a-z0-9.-]*@[0-9]+$" }),
  },
  { additionalProperties: false },
);

/** Knotentypen, auf die `nodeRef` verweisen kann */
export const NODE_REF_TYPES = ["consumer", "storage", "producer", "circuit"] as const;

/**
 * Verweis auf Knoten des Anlagenbaums vom Typ `nodeType` (Wert: Knoten-ID, mit `multiple` eine
 * Liste); der Core prüft beim Speichern, ob die Knoten existieren
 */
export const NodeRefField = Type.Object(
  {
    type: Type.Literal("nodeRef"),
    ...common,
    nodeType: Type.Union([
      Type.Literal("consumer"),
      Type.Literal("storage"),
      Type.Literal("producer"),
      Type.Literal("circuit"),
    ]),
    multiple: Type.Optional(Type.Boolean()),
  },
  { additionalProperties: false },
);

export const SettingField = Type.Union([
  StringField,
  NumberField,
  BooleanField,
  SelectField,
  SecretField,
  HostField,
  DurationField,
  ListField,
  DeviceRefField,
  NodeRefField,
]);
export type SettingField = Static<typeof SettingField>;
export type SettingFieldType = SettingField["type"];

export const SettingGroup = Type.Object(
  { id: SettingKey, label: I18nKey },
  { additionalProperties: false },
);
export type SettingGroup = Static<typeof SettingGroup>;

export const SettingsSchema = Type.Object(
  {
    groups: Type.Optional(Type.Array(SettingGroup, { maxItems: 20 })),
    fields: Type.Array(SettingField, { maxItems: MAX_SETTING_FIELDS }),
  },
  { additionalProperties: false },
);
export type SettingsSchema = Static<typeof SettingsSchema>;

/** Wert eines Felds; `null` heißt „nicht gesetzt“ */
export const SettingValue = Type.Union([
  Type.String(),
  Type.Number(),
  Type.Boolean(),
  Type.Array(Type.Union([Type.String(), Type.Number()])),
  Type.Null(),
]);
export type SettingValue = Static<typeof SettingValue>;

export const SettingValues = Type.Record(Type.String(), SettingValue);
export type SettingValues = Static<typeof SettingValues>;
