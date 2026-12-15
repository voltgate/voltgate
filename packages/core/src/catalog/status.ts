// Marketplace-Einträge: Release im gewählten Kanal, Status gegenüber der Installation und der
// Plattform-API, Suche über Id, Namen und Beschreibungen in allen Sprachen
import { compareVersions, satisfies } from "@voltgate/sdk/internal";
import type {
  CatalogChannel,
  CatalogRelease,
  MarketplaceEntry,
  MarketplaceQuery,
  MarketplaceStatus,
} from "@voltgate/sdk/schema";
import type { InstalledAddon } from "../addons/store.js";
import {
  channelOf,
  releaseFor,
  tierOf,
  uniqueEntries,
  type FoundEntry,
  type LoadedCatalog,
} from "./view.js";

/** Status eines Release: zuerst die API (`incompatible`), dann der Vergleich mit der Installation */
export function statusOf(
  release: CatalogRelease,
  installed: string | null,
  api: string,
): { status: MarketplaceStatus; reason: string | null } {
  const range = release.manifest.engines.voltgate;
  if (!satisfies(api, range)) {
    return { status: "incompatible", reason: `requires voltgate API ${range}, this is ${api}` };
  }
  if (installed === null) return { status: "available", reason: null };
  const order = compareVersions(release.version, installed);
  const status = order > 0 ? "update" : order === 0 ? "installed" : "newer-installed";
  return { status, reason: null };
}

/** Einträge passend zur Anfrage; ohne Kanal gilt für Installierte deren Kanal, sonst `stable` */
export function marketplaceEntries(
  loaded: LoadedCatalog[],
  installed: InstalledAddon[],
  query: MarketplaceQuery,
  api: string,
): MarketplaceEntry[] {
  return uniqueEntries(loaded).flatMap((found) => {
    const addon = installed.find((a) => a.manifest.id === found.entry.id) ?? null;
    const channel = query.channel ?? channelOf(addon?.channel ?? null);
    const picked = releaseFor(found.entry, channel);
    if (!picked || !matches(found, picked.release, query)) return [];
    return [toEntry(found, picked, addon?.manifest.version ?? null, api)];
  });
}

/** Verfügbares Update eines installierten Addons in seinem Kanal (nur kompatible Releases) */
export function updateOf(
  loaded: LoadedCatalog[],
  addon: InstalledAddon,
  api: string,
): string | null {
  const found = uniqueEntries(loaded).find((f) => f.entry.id === addon.manifest.id);
  const picked = found && releaseFor(found.entry, channelOf(addon.channel));
  if (!picked) return null;
  const { status } = statusOf(picked.release, addon.manifest.version, api);
  return status === "update" ? picked.release.version : null;
}

function toEntry(
  found: FoundEntry,
  picked: { channel: CatalogChannel; release: CatalogRelease },
  installedVersion: string | null,
  api: string,
): MarketplaceEntry {
  const { entry, catalog } = found;
  const { manifest, version } = picked.release;
  return {
    ...{ id: entry.id, catalog: catalog.id, tier: tierOf(found), channel: picked.channel, version },
    ...{ name: manifest.name, description: manifest.description, texts: manifest.texts },
    ...{ categories: manifest.categories, dependencies: manifest.dependencies },
    ...{ permissions: manifest.permissions, engines: manifest.engines },
    ...{ homepage: entry.homepage, license: entry.license, installedVersion },
    ...statusOf(picked.release, installedVersion, api),
  };
}

function matches(found: FoundEntry, release: CatalogRelease, query: MarketplaceQuery): boolean {
  if (query.category && !release.manifest.categories.includes(query.category)) return false;
  const q = query.q?.trim().toLowerCase();
  if (!q) return true;
  const texts = Object.values(release.manifest.texts).flatMap((t) => [t.name, t.description]);
  return [found.entry.id, ...texts].some((text) => text.toLowerCase().includes(q));
}
