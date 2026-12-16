// Eingefrorene Kopie von `CatalogIndex` aus Commit 40ea51c (Plattform-API 1.0.0-beta.16), samt der
// verwendeten Teilschemas. So prüfen die Tests, ob ein Core dieser Version neue Indizes noch liest.
// Nicht anpassen: Die Kopie steht für bereits ausgelieferte Cores.
import Type from "typebox";

const I18nKey = Type.String({
  pattern: "^[a-z][a-z0-9-]*(\\.[A-Za-z0-9_-]+)+$",
  maxLength: 200,
});

const AddonId = Type.String({ pattern: "^[a-z][a-z0-9-]{1,39}$" });

const AddonCategory = Type.Union([
  Type.Literal("device"),
  Type.Literal("function"),
  Type.Literal("view"),
  Type.Literal("locale"),
]);

const AddonPermissions = Type.Object(
  {
    network: Type.Optional(Type.Array(Type.String({ maxLength: 100 }), { maxItems: 20 })),
    history: Type.Optional(Type.Literal("write")),
    upload: Type.Optional(
      Type.Object(
        { maxMb: Type.Integer({ minimum: 1, maximum: 2048 }) },
        { additionalProperties: false },
      ),
    ),
  },
  { additionalProperties: false },
);

const VERSION = "^\\d+\\.\\d+\\.\\d+(-[0-9A-Za-z.-]+)?$";

const CatalogTexts = Type.Record(
  Type.String({ pattern: "^[a-z]{2,3}(-[A-Z]{2})?$" }),
  Type.Object({
    name: Type.String({ maxLength: 200 }),
    description: Type.String({ maxLength: 2000 }),
  }),
);

const CatalogManifest = Type.Object({
  name: I18nKey,
  description: I18nKey,
  categories: Type.Array(AddonCategory),
  dependencies: Type.Record(AddonId, Type.String({ maxLength: 100 })),
  permissions: AddonPermissions,
  engines: Type.Object({ voltgate: Type.String({ maxLength: 100 }) }),
  locales: Type.Array(Type.String({ maxLength: 10 }), { maxItems: 50 }),
  texts: CatalogTexts,
});

const CatalogRelease = Type.Object({
  version: Type.String({ pattern: VERSION }),
  url: Type.String({ pattern: "^https?://", maxLength: 1000 }),
  sha256: Type.String({ pattern: "^[0-9a-f]{64}$" }),
  manifest: CatalogManifest,
});

const CatalogIndexEntry = Type.Object({
  id: AddonId,
  tier: Type.Union([Type.Literal("official"), Type.Literal("community")]),
  homepage: Type.String({ maxLength: 1000 }),
  license: Type.String({ maxLength: 100 }),
  channels: Type.Object({
    stable: Type.Optional(CatalogRelease),
    beta: Type.Optional(CatalogRelease),
  }),
});

export const CatalogIndexBeta16 = Type.Object({
  generated: Type.String(),
  entries: Type.Array(CatalogIndexEntry, { maxItems: 5000 }),
});
