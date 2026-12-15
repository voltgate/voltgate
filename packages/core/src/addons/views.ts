// Views der aktiven Addons für die Shell: Modul-URL, Reihenfolge, Settings ohne Secrets
import { resolveSettings } from "@voltgate/sdk/internal";
import type { SettingValue, ViewInfo } from "@voltgate/sdk/schema";
import { addonBase } from "./import-map.js";
import { schemaOf } from "./settings.js";
import type { InstalledAddon } from "./store.js";

/** Ohne `order` stehen Views hinten */
const DEFAULT_ORDER = 500;

export function activeViews(addons: readonly InstalledAddon[]): ViewInfo[] {
  return addons
    .filter((addon) => addon.enabled)
    .flatMap((addon) => (addon.manifest.views ?? []).map((view) => toInfo(addon, view)))
    .sort((a, b) => a.order - b.order || a.addon.localeCompare(b.addon));
}

function toInfo(
  addon: InstalledAddon,
  view: NonNullable<InstalledAddon["manifest"]["views"]>[number],
) {
  const { id, version } = addon.manifest;
  return {
    addon: id,
    slot: view.slot,
    element: view.element,
    module: addonBase(id, version) + view.module,
    ...(view.label ? { label: view.label } : {}),
    ...(view.icon ? { icon: view.icon } : {}),
    ...(view.path ? { path: view.path } : {}),
    requires: view.requires ?? [],
    order: view.order ?? DEFAULT_ORDER,
  } satisfies ViewInfo;
}

/** Settings mit Defaults, ohne `secret`-Felder (Views laufen auch ohne Admin-Anmeldung) */
export function viewSettings(addon: InstalledAddon): Record<string, SettingValue> {
  const schema = schemaOf(addon.manifest.settings);
  const values = resolveSettings(schema, addon.settings);
  const secrets = new Set(schema.fields.filter((f) => f.type === "secret").map((f) => f.key));
  return Object.fromEntries(Object.entries(values).filter(([key]) => !secrets.has(key)));
}
