// REST-API für Kataloge (/api/v1/catalogs) und Marketplace (/api/v1/marketplace)
import Type, { type Static } from "typebox";
import { CapabilityId } from "../capabilities.js";
import { CatalogChannel, CatalogTexts } from "../catalog.js";
import { AddonCategory, AddonId, AddonPermissions } from "../manifest.js";
import { I18nKey } from "../settings-schema.js";
import { AddonInfo, AddonTier } from "./addons.js";
import { ErrorResponse } from "./common.js";

export const CatalogTier = Type.Union([Type.Literal("official"), Type.Literal("third-party")]);
export type CatalogTier = Static<typeof CatalogTier>;

/** `ok`: Index geladen und Signatur gültig, `error`: abgelehnt bzw. nicht erreichbar */
export const CatalogState = Type.Union([
  Type.Literal("unknown"),
  Type.Literal("ok"),
  Type.Literal("error"),
]);
export type CatalogState = Static<typeof CatalogState>;

export const CatalogInfo = Type.Object({
  id: Type.String(),
  url: Type.String(),
  tier: CatalogTier,
  /** Key-ID des Public Keys (Hex), `null` ohne Key */
  keyId: Type.Union([Type.String(), Type.Null()]),
  state: CatalogState,
  /** Grund für `error`, z. B. `catalog-invalid` oder `download-failed` */
  error: Type.Union([ErrorResponse, Type.Null()]),
  fetchedAt: Type.Union([Type.Number(), Type.Null()]),
  entries: Type.Integer({ minimum: 0 }),
});
export type CatalogInfo = Static<typeof CatalogInfo>;

export const CatalogList = Type.Object({ catalogs: Type.Array(CatalogInfo) });
export type CatalogList = Static<typeof CatalogList>;

/** Fremder Katalog: URL des Index und minisign-Public-Key; `confirm` nach dem Hinweis „von Dritten“ */
export const CatalogAddBody = Type.Object(
  {
    url: Type.String({ pattern: "^https?://", maxLength: 1000 }),
    publicKey: Type.String({ minLength: 1, maxLength: 500 }),
    confirm: Type.Optional(Type.Boolean()),
  },
  { additionalProperties: false },
);
export type CatalogAddBody = Static<typeof CatalogAddBody>;

export const CatalogParams = Type.Object({ id: Type.String({ maxLength: 40 }) });

export const MarketplaceStatus = Type.Union([
  Type.Literal("available"),
  Type.Literal("update"),
  Type.Literal("installed"),
  Type.Literal("newer-installed"),
  Type.Literal("incompatible"),
]);
export type MarketplaceStatus = Static<typeof MarketplaceStatus>;

export const MarketplaceQuery = Type.Object({
  q: Type.Optional(Type.String({ maxLength: 100 })),
  category: Type.Optional(AddonCategory),
  channel: Type.Optional(CatalogChannel),
});
export type MarketplaceQuery = Static<typeof MarketplaceQuery>;

export const MarketplaceEntry = Type.Object({
  id: AddonId,
  catalog: Type.String(),
  tier: AddonTier,
  channel: CatalogChannel,
  version: Type.String(),
  name: I18nKey,
  description: I18nKey,
  texts: CatalogTexts,
  categories: Type.Array(AddonCategory),
  dependencies: Type.Record(Type.String(), Type.String()),
  permissions: AddonPermissions,
  engines: Type.Object({ voltgate: Type.String() }),
  homepage: Type.String(),
  license: Type.String(),
  status: MarketplaceStatus,
  /** Grund für `incompatible`, z. B. `engines.voltgate ^0.9` */
  reason: Type.Union([Type.String(), Type.Null()]),
  installedVersion: Type.Union([Type.String(), Type.Null()]),
  /** Höchstens 30 Tage im Katalog (`added` des Eintrags) */
  isNew: Type.Boolean(),
});
export type MarketplaceEntry = Static<typeof MarketplaceEntry>;

export const MarketplaceList = Type.Object({ entries: Type.Array(MarketplaceEntry) });
export type MarketplaceList = Static<typeof MarketplaceList>;

/**
 * Gerätetyp eines nicht installierten, kompatiblen Addons aus einem Katalog (Kanal `stable`) für den
 * Dialog „Gerät hinzufügen“; `texts` sind die Texte des Addons samt `devices`
 */
export const MarketplaceDeviceType = Type.Object({
  addon: AddonId,
  type: Type.String(),
  name: I18nKey,
  description: Type.Optional(I18nKey),
  recommended: Type.Optional(Type.Boolean()),
  provides: Type.Array(CapabilityId),
  catalog: Type.String(),
  tier: AddonTier,
  channel: CatalogChannel,
  version: Type.String(),
  texts: CatalogTexts,
});
export type MarketplaceDeviceType = Static<typeof MarketplaceDeviceType>;

/** Fehler eines eingerichteten Katalogs (Katalog ohne Public Key gilt als nicht eingerichtet) */
export const MarketplaceCatalogError = Type.Object({
  catalog: Type.String(),
  error: ErrorResponse,
});
export type MarketplaceCatalogError = Static<typeof MarketplaceCatalogError>;

export const MarketplaceDeviceTypeList = Type.Object({
  types: Type.Array(MarketplaceDeviceType),
  errors: Type.Array(MarketplaceCatalogError),
});
export type MarketplaceDeviceTypeList = Static<typeof MarketplaceDeviceTypeList>;

/** Gewünschtes Addon; der Kanal gilt nur für dieses, Abhängigkeiten in ihrem eigenen Kanal */
export const MarketplacePlanBody = Type.Object(
  { id: AddonId, channel: Type.Optional(CatalogChannel) },
  { additionalProperties: false },
);
export type MarketplacePlanBody = Static<typeof MarketplacePlanBody>;

/** Installation nach Plan; `confirm` bestätigt Berechtigungen und Herkunft */
export const MarketplaceInstallBody = Type.Object(
  { id: AddonId, channel: Type.Optional(CatalogChannel), confirm: Type.Optional(Type.Boolean()) },
  { additionalProperties: false },
);
export type MarketplaceInstallBody = Static<typeof MarketplaceInstallBody>;

export const PlanStep = Type.Object({
  id: AddonId,
  version: Type.String(),
  previousVersion: Type.Union([Type.String(), Type.Null()]),
  /** `enable`: passende Abhängigkeit ist installiert, aber inaktiv */
  action: Type.Union([Type.Literal("install"), Type.Literal("update"), Type.Literal("enable")]),
  channel: CatalogChannel,
  catalog: Type.String(),
  tier: AddonTier,
  permissions: AddonPermissions,
  /** Von dieser Abhängigkeit gebraucht (`null` beim gewünschten Addon) */
  requiredBy: Type.Union([Type.String(), Type.Null()]),
});
export type PlanStep = Static<typeof PlanStep>;

/** Schritte in topologischer Reihenfolge (Abhängigkeiten zuerst) */
export const InstallPlan = Type.Object({ steps: Type.Array(PlanStep) });
export type InstallPlan = Static<typeof InstallPlan>;

export const MarketplaceInstallResult = Type.Object({ installed: Type.Array(AddonInfo) });
export type MarketplaceInstallResult = Static<typeof MarketplaceInstallResult>;

/** Update im Kanal des Addons; `confirm` bei Addons, die nicht offiziell sind */
export const AddonUpdateBody = Type.Object(
  { confirm: Type.Optional(Type.Boolean()) },
  { additionalProperties: false },
);
export type AddonUpdateBody = Static<typeof AddonUpdateBody>;

export const AddonChannelBody = Type.Object(
  { channel: CatalogChannel },
  { additionalProperties: false },
);
export type AddonChannelBody = Static<typeof AddonChannelBody>;

/** Verfügbare Sprachen (Core, Addons, Sprachpakete) */
export const LocaleList = Type.Object({ locales: Type.Array(Type.String()) });
export type LocaleList = Static<typeof LocaleList>;
