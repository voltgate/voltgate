// Geräte (Assets): ein Eintrag mit Name, Symbol, Raum, Funktion, Stromkreis und „Schalten erlauben“
// an genau einer Verbindung (`devices`). Aus Geräten, Stromkreisen und Netzgrenzen leitet der Core
// den Anlagenbaum ab (`GET /api/v1/site`).
import Type, { type Static } from "typebox";
import { DeviceCreateBody, DeviceId } from "./api/devices.js";
import { CapabilityId } from "./capabilities.js";
import { NodeId } from "./site.js";
import { VIEW_ICON_NAMES } from "./view-icons.js";

export const AssetFunction = Type.Union(
  [
    Type.Literal("grid"),
    Type.Literal("producer"),
    Type.Literal("storage"),
    Type.Literal("consumer"),
    Type.Literal("measurement"),
    Type.Literal("service"),
  ],
  { description: "Netz, Erzeuger, Speicher, Verbraucher, Messpunkt oder Dienst (ohne Knoten)" },
);
export type AssetFunction = Static<typeof AssetFunction>;

const AssetName = Type.String({ minLength: 1, maxLength: 80 });
const NullableId = Type.Union([NodeId, Type.Null()]);

export const Asset = Type.Object({
  id: NodeId,
  device: DeviceId,
  function: AssetFunction,
  name: Type.String(),
  icon: Type.Union([Type.String(), Type.Null()], {
    description: "Name aus `VIEW_ICON_NAMES`; `null` = Standard der Funktion",
  }),
  room: NullableId,
  circuit: NullableId,
  switchable: Type.Boolean({
    description: "Schalten erlauben: Ohne Erlaubnis sendet voltgate keinen Befehl an das Gerät",
  }),
  capability: Type.Union([CapabilityId, Type.Null()], {
    description: "Abgeleitet aus Funktion, Erlaubnis und den Capabilities der Verbindung",
  }),
  settings: Type.Record(Type.String(), Type.Unknown()),
  sort: Type.Integer({ description: "Reihenfolge im Baum (gemeinsam mit den Stromkreisen)" }),
  created: Type.Number(),
});
export type Asset = Static<typeof Asset>;

export const AssetList = Type.Object({ assets: Type.Array(Asset) });
export type AssetList = Static<typeof AssetList>;

export const AssetParams = Type.Object({ id: NodeId });
export type AssetParams = Static<typeof AssetParams>;

const AssetFields = {
  function: AssetFunction,
  name: AssetName,
  icon: Type.Optional(Type.Union([Type.Enum([...VIEW_ICON_NAMES]), Type.Null()])),
  room: Type.Optional(NullableId),
  circuit: Type.Optional(NullableId),
  settings: Type.Optional(Type.Record(Type.String(), Type.Unknown())),
};

/** Neues Gerät; ohne Angabe ohne Raum, ohne Stromkreis und ohne Erlaubnis */
export const AssetBody = Type.Object(
  { ...AssetFields, switchable: Type.Optional(Type.Boolean()) },
  { additionalProperties: false },
);
export type AssetBody = Static<typeof AssetBody>;

/** Ändern ersetzt alle Felder; „Schalten erlauben“ nur über `PUT …/switchable` */
export const AssetUpdateBody = Type.Object(AssetFields, { additionalProperties: false });
export type AssetUpdateBody = Static<typeof AssetUpdateBody>;

export const AssetSwitchableBody = Type.Object(
  { switchable: Type.Boolean() },
  { additionalProperties: false },
);
export type AssetSwitchableBody = Static<typeof AssetSwitchableBody>;

/** Vorhandene Verbindung oder eine neue; alle Geräte entstehen in einer Transaktion */
export const AssetsCreateBody = Type.Object(
  {
    device: Type.Union([
      DeviceCreateBody,
      Type.Object({ id: DeviceId }, { additionalProperties: false }),
    ]),
    assets: Type.Array(AssetBody, { minItems: 1, maxItems: 10 }),
  },
  { additionalProperties: false },
);
export type AssetsCreateBody = Static<typeof AssetsCreateBody>;
