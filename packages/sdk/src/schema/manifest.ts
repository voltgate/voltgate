// Manifest eines Addons (`voltgate-addon.json`); Inhalte über Pfade hinaus prüft `parseManifest`
import Type, { type Static, type TLiteral } from "typebox";
import { VERSION_PATTERN } from "../internal/semver.js";
import { CapabilityDef, CapabilityId } from "./capabilities.js";
import { I18nKey, SettingsSchema, SettingValue, SETTING_KEY_PATTERN } from "./settings-schema.js";
import { VIEW_ICON_NAMES } from "./view-icons.js";

export const MANIFEST_FILE = "voltgate-addon.json";

/** 2–40 Zeichen a-z, 0-9 und -, beginnend mit einem Buchstaben */
export const ADDON_ID_PATTERN = "^[a-z][a-z0-9-]{1,39}$";

export const AddonId = Type.String({ pattern: ADDON_ID_PATTERN });

/** Relativer Pfad im Paket (ohne `..`; geprüft von `isSafeRelativePath`) */
const PackagePath = Type.String({ minLength: 1, maxLength: 200 });

export const AddonCategory = Type.Union([
  Type.Literal("device"),
  Type.Literal("function"),
  Type.Literal("view"),
  Type.Literal("locale"),
]);
export type AddonCategory = Static<typeof AddonCategory>;

/** Berechtigungen, die schon Core 0.8.0 kannte (geschlossen im Katalog-Auszug, → ADR-011) */
export const BASE_PERMISSION_FIELDS = {
  network: Type.Optional(Type.Array(Type.String({ maxLength: 100 }), { maxItems: 20 })),
  history: Type.Optional(Type.Literal("write")),
  upload: Type.Optional(
    Type.Object(
      { maxMb: Type.Integer({ minimum: 1, maximum: 2048 }) },
      { additionalProperties: false },
    ),
  ),
};

/**
 * `network` ist nur eine Angabe zur Transparenz. Durchgesetzt werden `history`, `upload` (beide mit
 * Bestätigung beim Aktivieren) und `location` (ohne Bestätigung: sonst liefert `core.location` keine
 * Breite und Länge).
 */
export const AddonPermissions = Type.Object(
  { ...BASE_PERMISSION_FIELDS, location: Type.Optional(Type.Literal("read")) },
  { additionalProperties: false },
);
export type AddonPermissions = Static<typeof AddonPermissions>;

export const AddonRuntime = Type.Union([Type.Literal("worker"), Type.Literal("process")]);
export type AddonRuntime = Static<typeof AddonRuntime>;

/** Plattform eines Sidecars im Format `<os>-<arch>` wie `process.platform`/`process.arch` */
export const PLATFORM_PATTERN = "^(linux|darwin)-(arm64|x64)$";

export const ProcessDef = Type.Object(
  { bin: Type.Record(Type.String({ pattern: PLATFORM_PATTERN }), PackagePath) },
  { additionalProperties: false },
);

/** Gerätetyp: Kleinbuchstaben, Ziffern und `-`, z. B. `tapo-plug` */
export const DEVICE_TYPE_PATTERN = "^[a-z][a-z0-9-]{0,39}$";

/** Höchstzahl an Gerätetypen eines Addons */
export const MAX_DEVICE_TYPES = 50;

/** Höchstzahl an Capabilities, die ein Gerätetyp liefert */
export const MAX_DEVICE_PROVIDES = 20;

/** Höchstzahl früherer Typen, die ein Gerätetyp ersetzt */
export const MAX_DEVICE_REPLACES = 10;

/** Höchstzahl vorgeschlagener Geräte eines Gerätetyps */
export const MAX_DEVICE_ASSETS = 5;

/** Funktion eines Geräts, das an einer Verbindung dieses Typs entsteht (ohne Dienst) */
export const SuggestedAssetFunction = Type.Union(
  [
    Type.Literal("consumer"),
    Type.Literal("measurement"),
    Type.Literal("producer"),
    Type.Literal("storage"),
    Type.Literal("grid"),
  ],
  { description: "Function of a device created at a connection of this type" },
);
export type SuggestedAssetFunction = Static<typeof SuggestedAssetFunction>;

/**
 * Früherer Gerätetyp desselben Addons, den dieser Typ ersetzt: Der Core schreibt Verbindungen des
 * alten Typs beim Installieren, Aktualisieren und Start um (`type` = dieser Typ, `provides` aus dem
 * Eintrag, `config` = gespeichert ergänzt um `config` des Eintrags)
 */
export const ReplacedDeviceType = Type.Object(
  {
    type: Type.String({ pattern: DEVICE_TYPE_PATTERN }),
    provides: Type.Array(CapabilityId, { maxItems: MAX_DEVICE_PROVIDES, uniqueItems: true }),
    config: Type.Optional(Type.Record(Type.String({ pattern: SETTING_KEY_PATTERN }), SettingValue)),
  },
  { additionalProperties: false },
);
export type ReplacedDeviceType = Static<typeof ReplacedDeviceType>;

/**
 * Gerätetyp eines Addons. `provides` nennt, was ein Gerät des Typs höchstens kann: Core-Capabilities,
 * eigene (`<id>.<name>@<n>` unter `capabilities`) oder die einer Abhängigkeit; was eine Verbindung
 * wirklich kann, meldet der Verbindungstest. Datenpunkte gelten nach `staleAfter` Sekunden als
 * veraltet (Standard 3 × `pollInterval`, mindestens 30 s).
 */
export const DeviceTypeDef = Type.Object(
  {
    type: Type.String({ pattern: DEVICE_TYPE_PATTERN }),
    name: I18nKey,
    /** Hinweis im Dialog „Gerät hinzufügen“ (z. B. was im Gerät vorher freizuschalten ist) */
    description: Type.Optional(I18nKey),
    /** Im Dialog als „empfohlen“ markiert */
    recommended: Type.Optional(Type.Boolean()),
    provides: Type.Array(CapabilityId, { maxItems: MAX_DEVICE_PROVIDES, uniqueItems: true }),
    config: Type.Optional(SettingsSchema),
    pollInterval: Type.Optional(Type.Number({ minimum: 0.1, maximum: 86400 })),
    staleAfter: Type.Optional(Type.Number({ minimum: 30, maximum: 86400 })),
    replaces: Type.Optional(Type.Array(ReplacedDeviceType, { maxItems: MAX_DEVICE_REPLACES })),
    /** Geräte, die das Formular „Einordnen“ für eine Verbindung dieses Typs vorschlägt, in dieser Reihenfolge */
    assets: Type.Optional(
      Type.Array(SuggestedAssetFunction, {
        minItems: 1,
        maxItems: MAX_DEVICE_ASSETS,
        uniqueItems: true,
      }),
    ),
  },
  { additionalProperties: false },
);
export type DeviceTypeDef = Static<typeof DeviceTypeDef>;

/** Zielknoten einer Strategie: Verbraucher bzw. Speicher */
export const StrategyTargetType = Type.Union([Type.Literal("consumer"), Type.Literal("storage")]);
export type StrategyTargetType = Static<typeof StrategyTargetType>;

/**
 * Strategie eines Addons: liest `uses` (Capabilities), wirkt auf Knoten der Arten `targets` und hat
 * pro Zielknoten eine Config nach `config.<art>` (bearbeitet in `consumer.actions` bzw.
 * `storage.actions`). Secrets gehören in die Settings des Addons, nicht in die Config.
 */
export const StrategyDef = Type.Object(
  {
    id: Type.String({ pattern: SETTING_KEY_PATTERN }),
    name: I18nKey,
    description: Type.Optional(I18nKey),
    uses: Type.Array(CapabilityId, { maxItems: 10, uniqueItems: true }),
    targets: Type.Array(StrategyTargetType, { minItems: 1, maxItems: 2, uniqueItems: true }),
    config: Type.Optional(
      Type.Object(
        { consumer: Type.Optional(SettingsSchema), storage: Type.Optional(SettingsSchema) },
        { additionalProperties: false },
      ),
    ),
  },
  { additionalProperties: false },
);
export type StrategyDef = Static<typeof StrategyDef>;

export const ViewSlot = Type.Union([
  Type.Literal("page"),
  Type.Literal("dashboard.card"),
  Type.Literal("consumer.actions"),
  Type.Literal("storage.actions"),
  Type.Literal("device.detail"),
  Type.Literal("settings.section"),
]);

export type ViewSlot = Static<typeof ViewSlot>;

/** Literale aus einer festen Liste als Tupel, damit der statische Typ die Vereinigung der Werte bleibt */
function literals<const T extends readonly string[]>(values: T) {
  return values.map((value) => Type.Literal(value)) as unknown as {
    -readonly [K in keyof T]: TLiteral<T[K]>;
  };
}

/** Symbole der Navigation für Seiten (`page`): Icons von `voltgate-icon`, dazu der alte Name `tree` */
export const ViewIcon = Type.Union(literals(VIEW_ICON_NAMES));
export type ViewIcon = Static<typeof ViewIcon>;

/**
 * Web Component für einen Slot. Seiten (`page`) brauchen `label` und erscheinen in der Navigation
 * unter `#/a/<addon-id>/<path>`; `order` sortiert Seiten und Karten. Fehlt eine Capability aus
 * `requires` in der Anlage, blendet die Shell die View aus.
 */
export const ViewDef = Type.Object(
  {
    slot: ViewSlot,
    module: PackagePath,
    element: Type.String({ pattern: "^[a-z][a-z0-9]*-[a-z0-9-]+$" }),
    label: Type.Optional(I18nKey),
    icon: Type.Optional(ViewIcon),
    path: Type.Optional(Type.String({ pattern: "^[a-z0-9-]{1,40}$" })),
    requires: Type.Optional(Type.Array(CapabilityId, { maxItems: 10, uniqueItems: true })),
    order: Type.Optional(Type.Integer({ minimum: 0, maximum: 1000 })),
  },
  { additionalProperties: false },
);
export type ViewDef = Static<typeof ViewDef>;

/**
 * mDNS-Service-Typ im Manifest, z. B. `_shelly._tcp` oder `_go-e_go-eCharger._tcp` (Unterstrich und
 * Großbuchstaben, nicht nach RFC 6763, aber im Feld üblich). Der Core vergleicht ohne Rücksicht auf
 * Groß- und Kleinschreibung. Obermenge von `LEGACY_MDNS_TYPE_PATTERN`.
 */
export const MDNS_TYPE_PATTERN = "^_[A-Za-z0-9_-]{1,40}\\._(tcp|udp)$";

/**
 * Muster der Cores bis 0.10. Gilt weiter für `discovery.mdns` im Katalog-Index, weil ältere Cores
 * sonst den ganzen Index verwerfen; andere Typen stehen dort unter `discovery.extraMdns` (→ ADR-011)
 */
export const LEGACY_MDNS_TYPE_PATTERN = "^_[a-z0-9-]{1,40}\\._(tcp|udp)$";

/** Höchstzahl an mDNS-Service-Typen eines Addons */
export const MAX_MDNS_TYPES = 20;

export const AddonManifest = Type.Object(
  {
    id: AddonId,
    version: Type.String({ pattern: VERSION_PATTERN.source }),
    license: Type.String({ minLength: 1, maxLength: 100 }),
    name: I18nKey,
    description: I18nKey,
    engines: Type.Object(
      {
        voltgate: Type.String({
          minLength: 1,
          maxLength: 100,
          description: "Range of the platform API",
        }),
      },
      { additionalProperties: false },
    ),
    categories: Type.Array(AddonCategory, { minItems: 1, maxItems: 4, uniqueItems: true }),
    dependencies: Type.Optional(
      Type.Record(AddonId, Type.String({ minLength: 1, maxLength: 100 })),
    ),
    permissions: Type.Optional(AddonPermissions),
    runtime: Type.Optional(AddonRuntime),
    worker: Type.Optional(PackagePath),
    process: Type.Optional(ProcessDef),
    devices: Type.Optional(Type.Array(DeviceTypeDef, { maxItems: MAX_DEVICE_TYPES })),
    capabilities: Type.Optional(Type.Array(CapabilityDef, { maxItems: 20 })),
    strategies: Type.Optional(Type.Array(StrategyDef, { maxItems: 20 })),
    views: Type.Optional(Type.Array(ViewDef, { maxItems: 50 })),
    discovery: Type.Optional(
      Type.Object(
        {
          /** Service-Typen wie `_shelly._tcp`; Treffer gehen an `discover.identify` */
          mdns: Type.Optional(
            Type.Array(Type.String({ pattern: MDNS_TYPE_PATTERN }), { maxItems: MAX_MDNS_TYPES }),
          ),
          /** Das Addon sucht selbst (`discover.scan`) */
          scan: Type.Optional(Type.Boolean()),
        },
        { additionalProperties: false },
      ),
    ),
    settings: Type.Optional(SettingsSchema),
    locales: Type.Optional(
      Type.Array(Type.String({ pattern: "^[a-z]{2,3}(-[A-Z]{2})?$" }), {
        maxItems: 50,
        uniqueItems: true,
      }),
    ),
  },
  { additionalProperties: false },
);
export type AddonManifest = Static<typeof AddonManifest>;
