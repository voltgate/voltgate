// Discovery: mDNS-Treffer, vom Addon erkannte Geräte, Vorschläge für nicht laufende Addons und die
// Inbox (/api/v1/discovery)
import Type, { type Static } from "typebox";
import { AddonTier } from "./api/addons.js";
import { CatalogTexts } from "./catalog.js";
import { AddonId } from "./manifest.js";
import { I18nKey } from "./settings-schema.js";

/** Dienst aus mDNS, wie ihn der Core an `discover.identify` übergibt */
export const MdnsService = Type.Object({
  /** Instanzname, z. B. `shellyplugsg3-a1b2c3` */
  name: Type.String({ maxLength: 255 }),
  /** Service-Typ wie im Manifest, z. B. `_shelly._tcp` */
  type: Type.String({ maxLength: 100 }),
  /** Hostname aus dem SRV-Eintrag */
  host: Type.String({ maxLength: 255 }),
  addresses: Type.Array(Type.String({ maxLength: 64 }), { maxItems: 20 }),
  port: Type.Integer({ minimum: 0, maximum: 65535 }),
  txt: Type.Record(Type.String(), Type.String()),
});
export type MdnsService = Static<typeof MdnsService>;

const DetailValue = Type.Union([Type.String({ maxLength: 200 }), Type.Number()]);

/**
 * Vom Addon erkanntes Gerät. `config` füllt den Dialog „Gerät hinzufügen“ vor; `host` und `mac`
 * erkennen bereits angelegte Geräte. `details` (z. B. Modell, Firmware) zeigt die Inbox an.
 */
export const DiscoveredDevice = Type.Object({
  type: Type.String({ maxLength: 40 }),
  name: Type.String({ minLength: 1, maxLength: 80 }),
  host: Type.String({ minLength: 1, maxLength: 255 }),
  mac: Type.Optional(Type.String({ maxLength: 32 })),
  config: Type.Record(Type.String(), Type.Unknown()),
  details: Type.Optional(Type.Record(Type.String(), DetailValue)),
});
export type DiscoveredDevice = Static<typeof DiscoveredDevice>;

export const IdentifyResult = Type.Object({
  device: Type.Union([DiscoveredDevice, Type.Null()]),
});
export type IdentifyResult = Static<typeof IdentifyResult>;

export const ScanResult = Type.Object({
  devices: Type.Array(DiscoveredDevice, { maxItems: 200 }),
});
export type ScanResult = Static<typeof ScanResult>;

/** mDNS-Dienst, aus dem ein Eintrag stammt: Service-Typ und Instanzname */
export const DiscoveryServiceRef = Type.Object({
  type: Type.String({ maxLength: 100 }),
  name: Type.String({ maxLength: 255 }),
});
export type DiscoveryServiceRef = Static<typeof DiscoveryServiceRef>;

/**
 * Eintrag der Inbox; `id` bleibt für dasselbe Gerät gleich (auch nach einem Neustart). `service`
 * fehlt bei Einträgen aus `discover.scan`.
 */
export const DiscoveryEntry = Type.Object({
  id: Type.String(),
  addon: AddonId,
  found: Type.Number(),
  ...DiscoveredDevice.properties,
  details: Type.Record(Type.String(), DetailValue),
  service: Type.Optional(DiscoveryServiceRef),
});
export type DiscoveryEntry = Static<typeof DiscoveryEntry>;

/**
 * mDNS-Treffer für ein Addon, das nicht läuft: `install` (aus einem Katalog) bzw. `enable`
 * (installiert, inaktiv). `texts` sind Name und Beschreibung des Addons aus dem Katalog (bei
 * `enable` leer, die Texte des installierten Addons kennt die Shell). Die `id` entsteht aus Addon,
 * Service-Typ und Dienstname.
 */
export const DiscoverySuggestion = Type.Object({
  id: Type.String(),
  addon: AddonId,
  action: Type.Union([Type.Literal("install"), Type.Literal("enable")]),
  catalog: Type.Union([Type.String(), Type.Null()]),
  tier: AddonTier,
  name: I18nKey,
  texts: CatalogTexts,
  service: Type.Object({
    ...DiscoveryServiceRef.properties,
    host: Type.String({ maxLength: 255 }),
    addresses: Type.Array(Type.String({ maxLength: 64 })),
  }),
  found: Type.Number(),
});
export type DiscoverySuggestion = Static<typeof DiscoverySuggestion>;

/** Inbox ohne bekannte und ignorierte Geräte; `lastScan` ist das Ende der letzten Suche */
export const DiscoveryList = Type.Object({
  entries: Type.Array(DiscoveryEntry),
  suggestions: Type.Array(DiscoverySuggestion),
  scanning: Type.Boolean(),
  lastScan: Type.Union([Type.Number(), Type.Null()]),
});
export type DiscoveryList = Static<typeof DiscoveryList>;

export const DiscoveryParams = Type.Object({ id: Type.String({ maxLength: 64 }) });
