// Signierter Index eines Katalogs (`index.json` + `index.json.minisig`): je Addon Stufe, Lizenz und
// Kanäle mit Version, Download-URL, sha256 und einem Auszug aus dem Manifest samt Texten de/en.
// Alle Objekte bleiben offen (keine `additionalProperties: false`), damit neue Felder ältere Cores
// nicht brechen; Felder, die nach `beta.16` hinzukamen, sind optional.
import Type, { type Static } from "typebox";
import { CapabilityId } from "./capabilities.js";
import {
  AddonCategory,
  AddonId,
  AddonPermissions,
  DEVICE_TYPE_PATTERN,
  MAX_DEVICE_PROVIDES,
  MAX_DEVICE_TYPES,
  MAX_MDNS_TYPES,
  MDNS_TYPE_PATTERN,
} from "./manifest.js";
import { I18nKey } from "./settings-schema.js";

export const INDEX_FILE = "index.json";
export const SHA256_HEX_PATTERN = "^[0-9a-f]{64}$";
const VERSION = "^\\d+\\.\\d+\\.\\d+(-[0-9A-Za-z.-]+)?$";

export const CatalogChannel = Type.Union([Type.Literal("stable"), Type.Literal("beta")]);
export type CatalogChannel = Static<typeof CatalogChannel>;
export const CATALOG_CHANNELS: readonly CatalogChannel[] = ["stable", "beta"];

/** Stufe im offiziellen Katalog; Einträge fremder Kataloge gelten als `third-party` */
export const CatalogEntryTier = Type.Union([Type.Literal("official"), Type.Literal("community")]);
export type CatalogEntryTier = Static<typeof CatalogEntryTier>;

/** Längste Namen und Beschreibungen in den Texten des Index */
export const CATALOG_NAME_MAX = 200;
export const CATALOG_DESCRIPTION_MAX = 2000;

/** Name und Beschreibung eines Gerätetyps in einer Sprache */
export const CatalogDeviceText = Type.Object({
  name: Type.String({ maxLength: CATALOG_NAME_MAX }),
  description: Type.Optional(Type.String({ maxLength: CATALOG_DESCRIPTION_MAX })),
});
export type CatalogDeviceText = Static<typeof CatalogDeviceText>;

/**
 * Name und Beschreibung je Sprache (aus den Texten des Addons, für Suche und Anzeige), dazu die
 * Texte der Gerätetypen, damit die Shell sie vor der Installation zeigen kann
 */
export const CatalogTexts = Type.Record(
  Type.String({ pattern: "^[a-z]{2,3}(-[A-Z]{2})?$" }),
  Type.Object({
    name: Type.String({ maxLength: CATALOG_NAME_MAX }),
    description: Type.String({ maxLength: CATALOG_DESCRIPTION_MAX }),
    devices: Type.Optional(
      Type.Record(Type.String({ pattern: DEVICE_TYPE_PATTERN }), CatalogDeviceText),
    ),
  }),
);
export type CatalogTexts = Static<typeof CatalogTexts>;

/** Gerätetyp im Auszug: was der Dialog „Gerät hinzufügen“ vor der Installation braucht */
export const CatalogDeviceType = Type.Object({
  type: Type.String({ pattern: DEVICE_TYPE_PATTERN }),
  name: I18nKey,
  description: Type.Optional(I18nKey),
  recommended: Type.Optional(Type.Boolean()),
  provides: Type.Array(CapabilityId, { maxItems: MAX_DEVICE_PROVIDES }),
});
export type CatalogDeviceType = Static<typeof CatalogDeviceType>;

/** Discovery im Auszug: nur mDNS (eine eigene Suche braucht das laufende Addon) */
export const CatalogDiscovery = Type.Object({
  mdns: Type.Optional(
    Type.Array(Type.String({ pattern: MDNS_TYPE_PATTERN }), { maxItems: MAX_MDNS_TYPES }),
  ),
});
export type CatalogDiscovery = Static<typeof CatalogDiscovery>;

export const CatalogManifest = Type.Object({
  name: I18nKey,
  description: I18nKey,
  categories: Type.Array(AddonCategory),
  dependencies: Type.Record(AddonId, Type.String({ maxLength: 100 })),
  permissions: AddonPermissions,
  engines: Type.Object({ voltgate: Type.String({ maxLength: 100 }) }),
  /** Sprachen eines Sprachpakets (`locales` im Manifest) */
  locales: Type.Array(Type.String({ maxLength: 10 }), { maxItems: 50 }),
  texts: CatalogTexts,
  devices: Type.Optional(Type.Array(CatalogDeviceType, { maxItems: MAX_DEVICE_TYPES })),
  discovery: Type.Optional(CatalogDiscovery),
});
export type CatalogManifest = Static<typeof CatalogManifest>;

export const CatalogRelease = Type.Object({
  version: Type.String({ pattern: VERSION }),
  /** Unveränderliches Release-Asset (ZIP) */
  url: Type.String({ pattern: "^https?://", maxLength: 1000 }),
  sha256: Type.String({ pattern: SHA256_HEX_PATTERN }),
  manifest: CatalogManifest,
});
export type CatalogRelease = Static<typeof CatalogRelease>;

export const CatalogIndexEntry = Type.Object({
  id: AddonId,
  tier: CatalogEntryTier,
  homepage: Type.String({ maxLength: 1000 }),
  license: Type.String({ maxLength: 100 }),
  channels: Type.Object({
    stable: Type.Optional(CatalogRelease),
    beta: Type.Optional(CatalogRelease),
  }),
});
export type CatalogIndexEntry = Static<typeof CatalogIndexEntry>;

export const CatalogIndex = Type.Object({
  generated: Type.String({ description: "ISO-8601" }),
  entries: Type.Array(CatalogIndexEntry, { maxItems: 5000 }),
});
export type CatalogIndex = Static<typeof CatalogIndex>;
