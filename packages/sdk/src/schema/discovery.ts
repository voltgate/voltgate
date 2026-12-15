// Discovery: mDNS-Treffer, vom Addon erkannte Geräte und die Inbox (/api/v1/discovery)
import Type, { type Static } from "typebox";
import { AddonId } from "./manifest.js";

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

/** Eintrag der Inbox; `id` bleibt für dasselbe Gerät gleich (auch nach einem Neustart) */
export const DiscoveryEntry = Type.Object({
  id: Type.String(),
  addon: AddonId,
  found: Type.Number(),
  ...DiscoveredDevice.properties,
  details: Type.Record(Type.String(), DetailValue),
});
export type DiscoveryEntry = Static<typeof DiscoveryEntry>;

/** Inbox ohne bekannte und ignorierte Geräte; `lastScan` ist das Ende der letzten Suche */
export const DiscoveryList = Type.Object({
  entries: Type.Array(DiscoveryEntry),
  scanning: Type.Boolean(),
  lastScan: Type.Union([Type.Number(), Type.Null()]),
});
export type DiscoveryList = Static<typeof DiscoveryList>;

export const DiscoveryParams = Type.Object({ id: Type.String({ maxLength: 64 }) });
