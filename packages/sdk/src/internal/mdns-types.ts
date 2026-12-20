// mDNS-Service-Typen: Vergleich ohne Groß- und Kleinschreibung (DNS-Namen sind case-insensitive) und
// Aufteilung für den Katalog-Index: `mdns` nach dem alten Muster (Cores bis 0.10), der Rest in `extraMdns`
// (→ ADR-011)
import { LEGACY_MDNS_TYPE_PATTERN } from "../schema/manifest.js";

const LEGACY = new RegExp(LEGACY_MDNS_TYPE_PATTERN);

/** Vergleichbare Form eines Typs: `_go-e_go-eCharger._tcp` → `_go-e_go-echarger._tcp` */
export function normalizeMdnsType(type: string): string {
  return type.toLowerCase();
}

/** Typen eines Manifests für den Index: alte Form unter `mdns`, alle übrigen unter `extraMdns` */
export function splitMdnsTypes(types: readonly string[]): { mdns: string[]; extraMdns: string[] } {
  return {
    mdns: types.filter((type) => LEGACY.test(type)),
    extraMdns: types.filter((type) => !LEGACY.test(type)),
  };
}
