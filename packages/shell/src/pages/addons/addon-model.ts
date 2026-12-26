// Modell der Seite „Addons“ ohne DOM: Gruppen nach Kategorie, Herkunft als Etikett, Geräte je Addon,
// Icon je Kategorie, Updates und Ergebnis von „Nach Updates suchen“
import {
  SITE_WIDE_CAPABILITIES,
  type AddonCategory,
  type AddonInfo,
  type AddonStatusEntry,
  type CatalogInfo,
  type DeviceInfo,
  type DeviceTypeInfo,
  type MarketplaceDeviceType,
  type MarketplaceEntry,
} from "@voltgate/sdk/schema";
import type { BadgeVariant } from "@voltgate/ui";

/**
 * Status aus dem WS-Thema `addons` über eine REST-Antwort legen. Der Core meldet jede Änderung, bevor
 * er auf die auslösende Anfrage antwortet; eine später eintreffende Antwort (z. B. „Startet“ nach dem
 * Aktivieren) ist daher nie neuer als der zuletzt gemeldete Status (z. B. schon „Läuft“).
 */
export function withLiveStatus(
  addons: readonly AddonInfo[],
  live: ReadonlyMap<string, AddonStatusEntry>,
): AddonInfo[] {
  return addons.map((addon) => {
    const entry = live.get(addon.id);
    return entry ? { ...addon, enabled: entry.enabled, status: entry.status } : addon;
  });
}

/** Feste Reihenfolge der Gruppen in der Liste und den Filtern */
export const CATEGORY_ORDER: readonly AddonCategory[] = ["device", "function", "view", "locale"];

const CATEGORY_ICONS: Record<AddonCategory, string> = {
  device: "plug",
  function: "sparkle",
  view: "tiles",
  locale: "globe",
};

export interface AddonGroup {
  category: AddonCategory;
  addons: AddonInfo[];
}

/** Erste Kategorie in fester Reihenfolge; ohne Kategorie als Funktion */
export function categoryOf(categories: readonly AddonCategory[]): AddonCategory {
  return CATEGORY_ORDER.find((category) => categories.includes(category)) ?? "function";
}

export function categoryIcon(categories: readonly AddonCategory[]): string {
  return CATEGORY_ICONS[categoryOf(categories)];
}

/** Addons in Gruppen; leere Gruppen entfallen, innerhalb einer Gruppe die Reihenfolge der Liste */
export function groupAddons(addons: readonly AddonInfo[]): AddonGroup[] {
  return CATEGORY_ORDER.map((category) => ({
    category,
    addons: addons.filter((addon) => categoryOf(addon.categories) === category),
  })).filter((group) => group.addons.length > 0);
}

export type Origin = "bundled" | "local" | "official" | "community" | "third-party";

const ORIGIN_VARIANT: Record<Origin, BadgeVariant> = {
  bundled: "neutral",
  local: "warning",
  official: "info",
  community: "neutral",
  "third-party": "danger",
};

/** Herkunft: mitgeliefert, lokal (Upload, Ordner oder Stufe `local`), sonst nach Stufe des Katalogs */
export function originOf(info: Pick<AddonInfo, "source" | "tier">): {
  origin: Origin;
  variant: BadgeVariant;
} {
  const origin: Origin =
    info.source === "bundled"
      ? "bundled"
      : info.source !== "catalog" || info.tier === "local"
        ? "local"
        : info.tier;
  return { origin, variant: ORIGIN_VARIANT[origin] };
}

/** Anzahl der Geräte je Addon */
export function deviceCounts(devices: readonly Pick<DeviceInfo, "addon">[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const device of devices) counts.set(device.addon, (counts.get(device.addon) ?? 0) + 1);
  return counts;
}

/** Addons mit verfügbarem Update */
export function updatesOf(addons: readonly AddonInfo[]): AddonInfo[] {
  return addons.filter((addon) => addon.update !== null);
}

/** Auf der Seite des Addons gestartetes Update: läuft oder fertig */
export interface AddonUpdate {
  id: string;
  version: string;
  done: boolean;
}

/**
 * Karte „Version“: angebotene Version und Rückmeldung zum Update. Nach dem Update steht die alte Liste
 * noch kurz da, ihr Angebot gilt dann nicht mehr; ein weiteres Update (z. B. nach dem Wechsel auf Beta)
 * löst „Aktualisiert auf …“ ab.
 */
export function updateView(
  addon: Pick<AddonInfo, "id" | "update">,
  progress: AddonUpdate | null,
): { offered: string | null; note: AddonUpdate | null } {
  const note = progress?.id === addon.id ? progress : null;
  if (!note?.done) return { offered: addon.update, note };
  const stale = addon.update === note.version;
  const offered = stale ? null : addon.update;
  return { offered, note: offered ? null : note };
}

/** Ergebnis von „Nach Updates suchen“; `unchecked`: kein Update, aber ein Katalog nicht erreichbar */
export type CheckResult = "updates" | "up-to-date" | "unchecked";

export function checkResult(
  addons: readonly AddonInfo[],
  catalogs: readonly Pick<CatalogInfo, "state">[],
): CheckResult {
  if (updatesOf(addons).length > 0) return "updates";
  return catalogs.some((catalog) => catalog.state === "error") ? "unchecked" : "up-to-date";
}

/** Id des offiziellen Katalogs (wie im Core) */
const OFFICIAL_CATALOG = "voltgate";

/** Empfehlbar sind Capabilities für die ganze Anlage ohne Vertrag (also ohne Tarif) */
export const RECOMMENDABLE_CAPABILITIES: readonly string[] = SITE_WIDE_CAPABILITIES.filter(
  (capability) => capability !== "tariff.prices@1",
);

/**
 * „Passt zu deinem Haus“: höchstens ein verfügbares Addon mit `permissions.location`, das eine noch
 * fehlende Capability für die ganze Anlage anbietet; nur mit Breite und Länge. Offizieller Katalog
 * zuerst, dann nach Name.
 */
export function recommendations(
  entries: readonly MarketplaceEntry[],
  offers: readonly Pick<MarketplaceDeviceType, "addon" | "provides">[],
  installedTypes: readonly Pick<DeviceTypeInfo, "provides">[],
  hasLocation: boolean,
  nameOf: (entry: MarketplaceEntry) => string = (entry) => entry.id,
): MarketplaceEntry[] {
  if (!hasLocation) return [];
  const installed = new Set(installedTypes.flatMap((type) => type.provides));
  const missing = RECOMMENDABLE_CAPABILITIES.filter((capability) => !installed.has(capability));
  const offersMissing = (id: string) =>
    offers.some((o) => o.addon === id && o.provides.some((p) => missing.includes(p)));
  const candidates = entries.filter(
    (e) => e.status === "available" && e.permissions.location === "read" && offersMissing(e.id),
  );
  const rank = (e: MarketplaceEntry) => (e.catalog === OFFICIAL_CATALOG ? 0 : 1);
  candidates.sort((a, b) => rank(a) - rank(b) || nameOf(a).localeCompare(nameOf(b)));
  return candidates.slice(0, 1);
}
