// REST-API /api/v1/addons: Liste, Installation, Aktivierung, Settings, Uploads
import Type, { type Static } from "typebox";
import { AddonCategory, AddonId, AddonPermissions } from "../manifest.js";
import { I18nKey, SettingsSchema, SettingValue } from "../settings-schema.js";

export const AddonState = Type.Union([
  Type.Literal("disabled"),
  Type.Literal("starting"),
  Type.Literal("running"),
  Type.Literal("restarting"),
  Type.Literal("failed"),
  Type.Literal("stopped"),
]);
export type AddonState = Static<typeof AddonState>;

export const AddonStatus = Type.Object({
  state: AddonState,
  /** Letzter Fehler (Start, Absturz, Watchdog) */
  error: Type.Union([Type.String(), Type.Null()]),
  restarts: Type.Integer({ minimum: 0 }),
  nextRetryAt: Type.Union([Type.Number(), Type.Null()]),
});
export type AddonStatus = Static<typeof AddonStatus>;

/** `third-party`: aus einem fremden Katalog, `local`: als ZIP hochgeladen */
export const AddonTier = Type.Union([
  Type.Literal("official"),
  Type.Literal("community"),
  Type.Literal("third-party"),
  Type.Literal("local"),
]);
export type AddonTier = Static<typeof AddonTier>;

export const AddonSource = Type.Union([
  Type.Literal("bundled"),
  Type.Literal("upload"),
  Type.Literal("folder"),
  Type.Literal("catalog"),
]);

export const AddonInfo = Type.Object({
  id: AddonId,
  version: Type.String(),
  name: I18nKey,
  description: I18nKey,
  license: Type.String(),
  categories: Type.Array(AddonCategory),
  tier: AddonTier,
  source: AddonSource,
  channel: Type.Union([Type.String(), Type.Null()]),
  /** Neuere kompatible Version im Kanal des Addons (aus den Katalogen), sonst `null` */
  update: Type.Union([Type.String(), Type.Null()]),
  /** Release-Hinweise zu `update` aus dem Katalog, sonst `null` */
  updateNotes: Type.Union([Type.String(), Type.Null()]),
  enabled: Type.Boolean(),
  installedAt: Type.Number(),
  runtime: Type.Union([Type.Literal("worker"), Type.Literal("process"), Type.Literal("none")]),
  engines: Type.Object({ voltgate: Type.String() }),
  dependencies: Type.Record(Type.String(), Type.String()),
  permissions: AddonPermissions,
  /** Aktivieren nur mit `confirm: true` (Berechtigungen `history` oder `upload`) */
  confirmRequired: Type.Boolean(),
  hasSettings: Type.Boolean(),
  /** Fester Bestandteil von voltgate (Übersicht, Verlauf): lässt sich weder deaktivieren noch entfernen */
  required: Type.Boolean(),
  /** Ids der Strategien aus dem Manifest, auch bei inaktiven Addons (Reiter „Strategien“) */
  strategies: Type.Array(Type.String()),
  status: AddonStatus,
});
export type AddonInfo = Static<typeof AddonInfo>;

export const AddonList = Type.Object({ addons: Type.Array(AddonInfo) });
export type AddonList = Static<typeof AddonList>;

export const AddonParams = Type.Object({ id: Type.String({ maxLength: 40 }) });

export const AddonInstallResult = Type.Object({
  addon: AddonInfo,
  previousVersion: Type.Union([Type.String(), Type.Null()]),
});
export type AddonInstallResult = Static<typeof AddonInstallResult>;

export const AddonEnabledBody = Type.Object(
  { enabled: Type.Boolean(), confirm: Type.Optional(Type.Boolean()) },
  { additionalProperties: false },
);
export type AddonEnabledBody = Static<typeof AddonEnabledBody>;

/** Secrets erscheinen nur als `{set}` */
export const MaskedSettingValue = Type.Union([SettingValue, Type.Object({ set: Type.Boolean() })]);

export const AddonSettings = Type.Object({
  schema: SettingsSchema,
  values: Type.Record(Type.String(), MaskedSettingValue),
});
export type AddonSettings = Static<typeof AddonSettings>;

/** Teilmenge neuer Werte; bei Secrets heißt `{"set": true}` „unverändert“ */
export const AddonSettingsBody = Type.Object(
  { values: Type.Record(Type.String(), Type.Unknown()) },
  { additionalProperties: false },
);
export type AddonSettingsBody = Static<typeof AddonSettingsBody>;

export const UploadQuery = Type.Object({ name: Type.Optional(Type.String({ maxLength: 200 })) });

export const UploadResult = Type.Object({ name: Type.String(), size: Type.Integer() });
export type UploadResult = Static<typeof UploadResult>;

/** Statuseintrag im WS-Thema `addons` */
export const AddonStatusEntry = Type.Object({ id: AddonId, enabled: Type.Boolean(), status: AddonStatus });
export type AddonStatusEntry = Static<typeof AddonStatusEntry>;

export const AddonStatusList = Type.Object({ addons: Type.Array(AddonStatusEntry) });
export type AddonStatusList = Static<typeof AddonStatusList>;
