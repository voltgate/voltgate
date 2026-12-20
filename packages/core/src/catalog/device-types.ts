// Angebote aus den Katalogen für nicht installierte Addons: je Id der Eintrag des offiziellen
// Katalogs zuerst, im Kanal `stable`, nur kompatible Releases. Daraus die Gerätetypen für den
// Dialog „Gerät hinzufügen“ und die mDNS-Typen für Vorschläge der Inbox.
import { normalizeMdnsType } from "@voltgate/sdk/internal";
import type {
  AddonTier,
  CatalogChannel,
  CatalogDeviceType,
  CatalogDiscovery,
  CatalogRelease,
  CatalogTexts,
  MarketplaceDeviceType,
} from "@voltgate/sdk/schema";
import type { InstalledAddon } from "../addons/store.js";
import { statusOf } from "./status.js";
import { releaseFor, tierOf, uniqueEntries, type LoadedCatalog } from "./view.js";

/** Installierbares Addon aus einem Katalog */
export interface CatalogOffer {
  addon: string;
  catalog: string;
  tier: AddonTier;
  channel: CatalogChannel;
  release: CatalogRelease;
}

/** Nicht installierte Addons mit kompatiblem Release in `stable` */
export function catalogOffers(
  loaded: LoadedCatalog[],
  installed: InstalledAddon[],
  api: string,
): CatalogOffer[] {
  const ids = new Set(installed.map((addon) => addon.manifest.id));
  return uniqueEntries(loaded).flatMap((found) => {
    if (ids.has(found.entry.id)) return [];
    const picked = releaseFor(found.entry, "stable");
    if (!picked || statusOf(picked.release, null, api).status === "incompatible") return [];
    const { channel, release } = picked;
    const offer = { addon: found.entry.id, catalog: found.catalog.id, tier: tierOf(found) };
    return [{ ...offer, channel, release }];
  });
}

/** Gerätetypen aller Angebote; ein alter Index ohne `devices` liefert keine */
export function marketplaceDeviceTypes(offers: CatalogOffer[]): MarketplaceDeviceType[] {
  return offers.flatMap((offer) =>
    (offer.release.manifest.devices ?? []).map((device) => deviceType(offer, device)),
  );
}

/** Nur bekannte Felder: der Index darf später weitere enthalten */
function deviceType(offer: CatalogOffer, device: CatalogDeviceType): MarketplaceDeviceType {
  const { addon, catalog, tier, channel, release } = offer;
  return {
    ...{ addon, type: device.type, name: device.name, provides: device.provides },
    ...(device.description ? { description: device.description } : {}),
    ...(device.recommended !== undefined ? { recommended: device.recommended } : {}),
    ...{ catalog, tier, channel, version: release.version, texts: release.manifest.texts },
  };
}

/** Addon aus einem Katalog, das Geräte per mDNS erkennt */
export interface DiscoveryOffer {
  addon: string;
  catalog: string;
  tier: AddonTier;
  /** i18n-Schlüssel des Addon-Namens */
  name: string;
  /** Name und Beschreibung je Sprache */
  texts: CatalogTexts;
  mdns: string[];
}

/**
 * Angebote mit `discovery.mdns` bzw. `extraMdns` (zusammengeführt, kleingeschrieben); ein alter
 * Index ohne das Feld liefert keine
 */
export function discoveryOffers(offers: CatalogOffer[]): DiscoveryOffer[] {
  return offers.flatMap(({ addon, catalog, tier, release }) => {
    const { name, texts, discovery } = release.manifest;
    const mdns = mdnsTypesOf(discovery);
    return mdns.length > 0 ? [{ addon, catalog, tier, name, texts: addonTexts(texts), mdns }] : [];
  });
}

function mdnsTypesOf(discovery: CatalogDiscovery | undefined): string[] {
  const all = [...(discovery?.mdns ?? []), ...(discovery?.extraMdns ?? [])];
  return [...new Set(all.map(normalizeMdnsType))];
}

/** Nur Name und Beschreibung des Addons (ohne die Texte der Gerätetypen) */
function addonTexts(texts: CatalogTexts): CatalogTexts {
  return Object.fromEntries(
    Object.entries(texts).map(([lang, { name, description }]) => [lang, { name, description }]),
  );
}
