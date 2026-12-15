// Signierter Index eines Katalogs (`index.json` + `index.json.minisig`): je Addon Stufe, Lizenz und
// Kanäle mit Version, Download-URL, sha256 und einem Auszug aus dem Manifest samt Texten de/en
import Type, { type Static } from "typebox";
import { AddonCategory, AddonId, AddonPermissions } from "./manifest.js";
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

/** Name und Beschreibung je Sprache (aus den Texten des Addons, für Suche und Anzeige) */
export const CatalogTexts = Type.Record(
  Type.String({ pattern: "^[a-z]{2,3}(-[A-Z]{2})?$" }),
  Type.Object({
    name: Type.String({ maxLength: 200 }),
    description: Type.String({ maxLength: 2000 }),
  }),
);
export type CatalogTexts = Static<typeof CatalogTexts>;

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
