// Modell der Seite „Addons“ ohne DOM: Gruppen nach Kategorie, Herkunft als Etikett, Geräte je Addon,
// Icon je Kategorie und Updates
import type { AddonCategory, AddonInfo, DeviceInfo } from "@voltgate/sdk/schema";
import type { BadgeVariant } from "@voltgate/ui";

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
