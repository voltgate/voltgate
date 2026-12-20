// Signierter Index eines Katalogs (`index.json` + `index.json.minisig`): je Addon Stufe, Lizenz und
// Kanäle mit Version, Download-URL, sha256 und einem Auszug aus dem Manifest samt Texten de/en.
// Alle Objekte bleiben offen (keine `additionalProperties: false`), damit neue Felder ältere Cores
// nicht brechen; Felder, die nach `beta.16` hinzukamen, sind optional.
import Type, { type Static } from "typebox";
import { CapabilityId } from "./capabilities.js";
import {
  AddonCategory,
  AddonId,
  BASE_PERMISSION_FIELDS,
  DEVICE_TYPE_PATTERN,
  MAX_DEVICE_PROVIDES,
  MAX_DEVICE_TYPES,
  LEGACY_MDNS_TYPE_PATTERN,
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

/**
 * Discovery im Auszug: nur mDNS (eine eigene Suche braucht das laufende Addon). `mdns` nur nach dem
 * alten Muster (Cores bis 0.10), damit ältere Cores den Index lesen; die übrigen Typen in `extraMdns`
 */
export const CatalogDiscovery = Type.Object({
  mdns: Type.Optional(
    Type.Array(Type.String({ pattern: LEGACY_MDNS_TYPE_PATTERN }), { maxItems: MAX_MDNS_TYPES }),
  ),
  extraMdns: Type.Optional(
    Type.Array(Type.String({ pattern: MDNS_TYPE_PATTERN }), { maxItems: MAX_MDNS_TYPES }),
  ),
});
export type CatalogDiscovery = Static<typeof CatalogDiscovery>;

/**
 * Berechtigungen, die Core 0.8.0 kannte; geschlossen wie damals, damit ältere Cores den Index lesen.
 * Neue Berechtigungen kommen nie hierher, sondern nach `extraPermissions`.
 */
export const CatalogBasePermissions = Type.Object(BASE_PERMISSION_FIELDS, {
  additionalProperties: false,
});
export type CatalogBasePermissions = Static<typeof CatalogBasePermissions>;

/**
 * Berechtigungen ab Plattform-API `beta.36` (offen, auch für künftige Berechtigungen);
 * `permissionsOf` führt sie mit `permissions` zusammen
 */
export const CatalogExtraPermissions = Type.Object({
  location: Type.Optional(Type.Literal("read")),
});
export type CatalogExtraPermissions = Static<typeof CatalogExtraPermissions>;

export const CatalogManifest = Type.Object({
  name: I18nKey,
  description: I18nKey,
  categories: Type.Array(AddonCategory),
  dependencies: Type.Record(AddonId, Type.String({ maxLength: 100 })),
  permissions: CatalogBasePermissions,
  extraPermissions: Type.Optional(CatalogExtraPermissions),
  engines: Type.Object({ voltgate: Type.String({ maxLength: 100 }) }),
  /** Sprachen eines Sprachpakets (`locales` im Manifest) */
  locales: Type.Array(Type.String({ maxLength: 10 }), { maxItems: 50 }),
  texts: CatalogTexts,
  devices: Type.Optional(Type.Array(CatalogDeviceType, { maxItems: MAX_DEVICE_TYPES })),
  discovery: Type.Optional(CatalogDiscovery),
});
export type CatalogManifest = Static<typeof CatalogManifest>;

/** Höchstlänge der Release-Hinweise im Index (Abschnitt aus RELEASES.md) */
export const CATALOG_NOTES_MAX = 4000;
/** Kalendertag `YYYY-MM-DD` */
export const DATE_PATTERN = "^\\d{4}-\\d{2}-\\d{2}$";

// `published`, `notes` und `added` ab 1.0.0-beta.39; optional, ältere Cores lesen sie nicht (→ ADR-011)
export const CatalogRelease = Type.Object({
  version: Type.String({ pattern: VERSION }),
  /** Unveränderliches Release-Asset (ZIP) */
  url: Type.String({ pattern: "^https?://", maxLength: 1000 }),
  sha256: Type.String({ pattern: SHA256_HEX_PATTERN }),
  manifest: CatalogManifest,
  /** Tag der Veröffentlichung (Datum der Überschrift in RELEASES.md) */
  published: Type.Optional(Type.String({ pattern: DATE_PATTERN })),
  /** Release-Hinweise als Klartext (Abschnitt der Version in RELEASES.md) */
  notes: Type.Optional(Type.String({ maxLength: CATALOG_NOTES_MAX })),
});
export type CatalogRelease = Static<typeof CatalogRelease>;

export const CatalogIndexEntry = Type.Object({
  id: AddonId,
  tier: CatalogEntryTier,
  homepage: Type.String({ maxLength: 1000 }),
  license: Type.String({ maxLength: 100 }),
  /** Tag der Aufnahme in den Katalog; daraus „neu“ im Marketplace */
  added: Type.Optional(Type.String({ pattern: DATE_PATTERN })),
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
