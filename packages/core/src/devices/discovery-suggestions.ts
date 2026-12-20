// Quellen der Discovery und Vorschläge aus mDNS-Treffern (reine Funktionen): laufende Addons
// erkennen Geräte selbst; für Treffer ohne laufendes Addon schlägt die Inbox installierte, inaktive
// Addons (`enable`) und Addons aus den Katalogen (`install`) vor.
import type {
  AddonTier,
  CatalogTexts,
  DiscoverySuggestion,
  MdnsService,
} from "@voltgate/sdk/schema";
import { normalizeMdnsType } from "@voltgate/sdk/internal";
import { createHash } from "node:crypto";
import type { InstalledAddon } from "../addons/store.js";
import type { DiscoveryOffer } from "../catalog/device-types.js";

/** Laufendes Addon mit Discovery laut Manifest */
export interface RunningSource {
  id: string;
  mdns: string[];
  scan: boolean;
}

/** Addon, das nicht läuft, aber passende mDNS-Typen kennt */
export interface SuggestionSource {
  addon: string;
  action: DiscoverySuggestion["action"];
  catalog: string | null;
  tier: AddonTier;
  name: string;
  texts: CatalogTexts;
  mdns: string[];
}

/** Kurzer, stabiler Hash (16 Hex-Zeichen) für Ids der Inbox */
export function shortHash(text: string): string {
  return createHash("sha256").update(text).digest("hex").slice(0, 16);
}

export function suggestionId(addon: string, type: string, name: string): string {
  return shortHash(`suggestion|${addon}|${type}|${name}`);
}

/** Installierte, inaktive Addons mit mDNS-Typen */
export function inactiveSources(installed: InstalledAddon[]): SuggestionSource[] {
  return installed.flatMap((addon) => {
    const mdns = normalizedTypes(addon.manifest.discovery?.mdns ?? []);
    if (addon.enabled || mdns.length === 0) return [];
    const { id, name } = addon.manifest;
    return [
      {
        addon: id,
        action: "enable" as const,
        catalog: addon.catalog,
        tier: addon.tier,
        name,
        texts: {},
        mdns,
      },
    ];
  });
}

/** Angebote der Kataloge als Quellen für `install` */
export function offerSources(offers: DiscoveryOffer[]): SuggestionSource[] {
  return offers.map((offer) => ({ ...offer, action: "install" as const }));
}

/** Alle Service-Typen einer Suche, ohne Doppelte */
export function searchTypes(running: RunningSource[], candidates: SuggestionSource[]): string[] {
  return [...new Set([...running, ...candidates].flatMap((source) => source.mdns))];
}

/**
 * Vorschläge für Treffer, deren Service-Typ kein laufendes Addon bedient: je passendem Addon einer.
 * `previous` liefert den Zeitpunkt des ersten Fundes bereits bekannter Vorschläge.
 */
export function suggestionsFor(
  services: MdnsService[],
  running: RunningSource[],
  candidates: SuggestionSource[],
  firstSeen: (id: string) => number,
): DiscoverySuggestion[] {
  const served = new Set(running.flatMap((source) => source.mdns.map(normalizeMdnsType)));
  return services
    .filter((service) => !served.has(normalizeMdnsType(service.type)))
    .flatMap((service) =>
      candidates
        .filter((source) => matchesType(source.mdns, service.type))
        .map((source) => toSuggestion(source, service, firstSeen)),
    );
}

/** Typen kleingeschrieben und ohne Doppelte (→ `normalizeMdnsType`) */
export function normalizedTypes(types: readonly string[]): string[] {
  return [...new Set(types.map(normalizeMdnsType))];
}

/** Gehört der Typ eines Treffers zu den Typen einer Quelle (ohne Groß- und Kleinschreibung)? */
export function matchesType(types: readonly string[], type: string): boolean {
  const wanted = normalizeMdnsType(type);
  return types.some((each) => normalizeMdnsType(each) === wanted);
}

function toSuggestion(
  source: SuggestionSource,
  service: MdnsService,
  firstSeen: (id: string) => number,
): DiscoverySuggestion {
  const { addon, action, catalog, tier, name, texts } = source;
  const id = suggestionId(addon, service.type, service.name);
  const { type, host, addresses } = service;
  return {
    ...{ id, addon, action, catalog, tier, name, texts },
    service: { type, name: service.name, host, addresses },
    found: firstSeen(id),
  };
}

/** Signatur einer Menge von Ids, z. B. der laufenden Addons mit Discovery */
export function signatureOf(ids: Iterable<string>): string {
  return [...new Set(ids)].sort().join(",");
}

/** Signatur der Angebote: Addon und mDNS-Typen */
export function offerSignature(offers: DiscoveryOffer[]): string {
  return signatureOf(offers.flatMap((offer) => offer.mdns.map((type) => `${offer.addon}:${type}`)));
}
