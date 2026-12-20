// Views der aktiven Addons für die Shell: Modul-URL, Reihenfolge, Settings ohne Secrets und die
// Capabilities der Anlage (für `requires`)
import { resolveSettings } from "@voltgate/sdk/internal";
import {
  SITE_WIDE_CAPABILITIES,
  type DeviceInfo,
  type SettingValue,
  type SiteNode,
  type ViewInfo,
  type ViewList,
} from "@voltgate/sdk/schema";
import { addonBase } from "./import-map.js";
import { schemaOf } from "./settings.js";
import type { InstalledAddon } from "./store.js";

export interface ViewServiceDeps {
  addons: () => readonly InstalledAddon[];
  siteNodes: () => readonly Pick<SiteNode, "device">[];
  devices: () => readonly Pick<DeviceInfo, "id" | "enabled" | "provides">[];
}

export class ViewService {
  constructor(private readonly deps: ViewServiceDeps) {}

  /** Aktive Views, ihre Settings je Addon und die Capabilities der Anlage */
  list(): ViewList {
    const addons = this.deps.addons();
    const views = activeViews(addons);
    const withViews = new Set(views.map((view) => view.addon));
    const settings = Object.fromEntries(
      addons
        .filter((a) => withViews.has(a.manifest.id))
        .map((a) => [a.manifest.id, viewSettings(a)]),
    );
    const capabilities = siteCapabilities(this.deps.siteNodes(), this.deps.devices());
    return { views, settings, capabilities };
  }
}

/** Capabilities aller Geräte, die ein Knoten der Anlage bedient, dazu anlagenweite aktiver Geräte */
export function siteCapabilities(
  nodes: readonly Pick<SiteNode, "device">[],
  devices: readonly Pick<DeviceInfo, "id" | "enabled" | "provides">[],
): string[] {
  const used = new Set(nodes.flatMap((node) => (node.device ? [node.device] : [])));
  const provides = devices.filter((device) => used.has(device.id)).flatMap((d) => d.provides);
  const siteWide = devices
    .filter((device) => device.enabled)
    .flatMap((d) => d.provides.filter((id) => SITE_WIDE_CAPABILITIES.includes(id)));
  return [...new Set([...provides, ...siteWide])].sort();
}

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
