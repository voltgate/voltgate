// REST-API /api/v1/devices, /api/v1/device-types und /api/v1/capabilities
import Type, { type Static } from "typebox";
import { CapabilityDef, CapabilityId, DatapointEntry } from "../capabilities.js";
import { AddonId, SuggestedAssetFunction } from "../manifest.js";
import { I18nKey, SettingsSchema, SettingValues } from "../settings-schema.js";
import { MaskedSettingValue } from "./addons.js";

/** Kennung eines Geräts: Kleinbuchstaben, Ziffern und `-`, aus dem Namen erzeugt */
export const DEVICE_ID_PATTERN = "^[a-z0-9][a-z0-9-]{0,62}$";
export const DeviceId = Type.String({ pattern: DEVICE_ID_PATTERN });

export const CapabilityList = Type.Object({ capabilities: Type.Array(CapabilityDef) });
export type CapabilityList = Static<typeof CapabilityList>;

export const DeviceTypeInfo = Type.Object({
  addon: AddonId,
  type: Type.String(),
  name: I18nKey,
  description: Type.Optional(I18nKey),
  recommended: Type.Optional(Type.Boolean()),
  provides: Type.Array(CapabilityId),
  config: SettingsSchema,
  /** Geräte, die das Formular „Einordnen“ vorschlägt (`devices[].assets` des Manifests) */
  assets: Type.Optional(Type.Array(SuggestedAssetFunction)),
  /** Das Addon wird beim Anlegen des ersten Geräts aktiviert */
  addonEnabled: Type.Boolean(),
});
export type DeviceTypeInfo = Static<typeof DeviceTypeInfo>;

export const DeviceTypeList = Type.Object({ types: Type.Array(DeviceTypeInfo) });
export type DeviceTypeList = Static<typeof DeviceTypeList>;

/** `ok`/`error` meldet das Gerät; `disabled` (Gerät aus), `offline` (Addon läuft nicht) */
export const DeviceState = Type.Union([
  Type.Literal("ok"),
  Type.Literal("error"),
  Type.Literal("disabled"),
  Type.Literal("offline"),
]);
export type DeviceState = Static<typeof DeviceState>;

export const DeviceStatus = Type.Object({
  state: DeviceState,
  message: Type.Union([Type.String(), Type.Null()]),
});
export type DeviceStatus = Static<typeof DeviceStatus>;

/** Capabilities, die der Verbindungstest erkannt hat; Teilmenge der `provides` des Typs */
export const DetectedProvides = Type.Array(CapabilityId, {
  maxItems: 20,
  uniqueItems: true,
  description: "Capabilities detected by the connection test (subset of the type's provides)",
});

/** Modell im Klartext, wie es das Gerät meldet (z. B. „Shelly Plus Plug S“) */
export const DeviceModel = Type.String({
  minLength: 1,
  maxLength: 80,
  description: "Model as reported by the device, plain text",
});

/**
 * Feste Kennung des Geräts (normalisierte MAC oder Seriennummer, nie Name oder IP). Der Core
 * vergleicht sie mit der gespeicherten und schaltet bei einer Abweichung nicht (→ ADR-009)
 */
export const DeviceIdentityValue = Type.String({
  minLength: 1,
  maxLength: 80,
  description: "Fixed identity the device reports (MAC, serial number); never a name or IP",
});

export const DeviceIdentity = Type.Object({
  value: DeviceIdentityValue,
  /** Aus einem Verbindungstest übernommen (sonst vorläufig, erste Meldung des Geräts) */
  confirmed: Type.Boolean(),
  /** Abweichende Kennung, die das Gerät gerade meldet; `null` ohne Abweichung */
  mismatch: Type.Union([DeviceIdentityValue, Type.Null()]),
});
export type DeviceIdentity = Static<typeof DeviceIdentity>;

export const DeviceInfo = Type.Object({
  id: DeviceId,
  addon: AddonId,
  type: Type.String(),
  name: Type.String(),
  enabled: Type.Boolean(),
  created: Type.Number(),
  /** Wirksame Capabilities: erkannt beim Test ∩ Typ, ohne Erkennung die des Typs */
  provides: Type.Array(CapabilityId),
  /** Modell aus dem letzten Test, `null` = unbekannt */
  model: Type.Union([DeviceModel, Type.Null()]),
  /** Gespeicherte Kennung, `null` = noch keine */
  identity: Type.Union([DeviceIdentity, Type.Null()]),
  status: DeviceStatus,
});
export type DeviceInfo = Static<typeof DeviceInfo>;

export const DeviceList = Type.Object({ devices: Type.Array(DeviceInfo) });
export type DeviceList = Static<typeof DeviceList>;

export const DeviceDetail = Type.Object({
  device: DeviceInfo,
  datapoints: Type.Array(DatapointEntry),
});
export type DeviceDetail = Static<typeof DeviceDetail>;

const DeviceName = Type.String({ minLength: 1, maxLength: 80 });

export const DeviceCreateBody = Type.Object(
  {
    addon: AddonId,
    type: Type.String({ maxLength: 40 }),
    name: DeviceName,
    config: Type.Record(Type.String(), Type.Unknown()),
    enabled: Type.Optional(Type.Boolean()),
    /** Aus dem erfolgreichen Test; ohne gelten die `provides` des Typs */
    provides: Type.Optional(DetectedProvides),
    model: Type.Optional(DeviceModel),
    /** Aus dem erfolgreichen Test; gilt als bestätigt */
    identity: Type.Optional(DeviceIdentityValue),
  },
  { additionalProperties: false },
);
export type DeviceCreateBody = Static<typeof DeviceCreateBody>;

/**
 * Teilmenge; bei Secrets in `config` heißt `{"set": true}` „unverändert“. `provides`, `model` und
 * `identity` nur nach einem erfolgreichen neuen Test; fällt dabei das Schalten weg, entzieht der Core
 * die Erlaubnis, passt eine Funktion nicht mehr, kommt 409 `capability-missing`. Ändert sich `config`
 * ohne `identity`, löscht der Core die gespeicherte Kennung
 */
export const DeviceUpdateBody = Type.Object(
  {
    name: Type.Optional(DeviceName),
    enabled: Type.Optional(Type.Boolean()),
    config: Type.Optional(Type.Record(Type.String(), Type.Unknown())),
    provides: Type.Optional(DetectedProvides),
    model: Type.Optional(DeviceModel),
    identity: Type.Optional(DeviceIdentityValue),
  },
  { additionalProperties: false },
);
export type DeviceUpdateBody = Static<typeof DeviceUpdateBody>;

export const DeviceConfig = Type.Object({
  schema: SettingsSchema,
  values: Type.Record(Type.String(), MaskedSettingValue),
});
export type DeviceConfig = Static<typeof DeviceConfig>;

/** Config prüfen, ohne zu speichern; mit `device` gelten unveränderte Secrets des Geräts */
export const DeviceTestBody = Type.Object(
  {
    addon: AddonId,
    type: Type.String({ maxLength: 40 }),
    config: Type.Record(Type.String(), Type.Unknown()),
    device: Type.Optional(DeviceId),
  },
  { additionalProperties: false },
);
export type DeviceTestBody = Static<typeof DeviceTestBody>;

export const TestMessage = Type.Object({
  key: Type.String({ maxLength: 200 }),
  params: Type.Optional(Type.Record(Type.String(), Type.Union([Type.String(), Type.Number()]))),
});

export const DeviceTestResult = Type.Object({
  ok: Type.Boolean(),
  message: TestMessage,
  details: Type.Optional(Type.Record(Type.String(), Type.Unknown())),
  /** Was das Gerät kann (⊆ `provides` des Typs); ohne gelten die des Typs */
  provides: Type.Optional(DetectedProvides),
  model: Type.Optional(DeviceModel),
  identity: Type.Optional(DeviceIdentityValue),
});
export type DeviceTestResult = Static<typeof DeviceTestResult>;

export const DeviceParams = Type.Object({ id: Type.String({ maxLength: 63 }) });

export const CommandBody = Type.Object(
  {
    capability: CapabilityId,
    name: Type.String({ maxLength: 40 }),
    args: Type.Record(Type.String(), Type.Unknown()),
  },
  { additionalProperties: false },
);
export type CommandBody = Static<typeof CommandBody>;

/** Bestätigt heißt: das Gerät hat den verlangten Zustand gemeldet (nach `ms`) */
export const CommandResult = Type.Object({ confirmed: Type.Literal(true), ms: Type.Number() });
export type CommandResult = Static<typeof CommandResult>;

export const DatapointList = Type.Object({ datapoints: Type.Array(DatapointEntry) });
export type DatapointList = Static<typeof DatapointList>;

/** Config eines Geräts, wie sie der Worker erhält (Secrets offen) */
export const DeviceConfigure = Type.Object({
  id: DeviceId,
  type: Type.String(),
  config: SettingValues,
  /** Wirksame Capabilities der Verbindung (`ctx.provides`) */
  provides: Type.Array(CapabilityId),
});
