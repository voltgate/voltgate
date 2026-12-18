// Marketplace-Einträge: Release im gewählten Kanal, Status gegenüber der Installation und der
// Plattform-API, Suche über Id, Namen und Beschreibungen in allen Sprachen
import { compareVersions, permissionsOf, satisfies } from "@voltgate/sdk/internal";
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

const NEW_DAYS = 30;
const DAY_MS = 86_400_000;

/**
 * „neu“: `added` liegt höchstens 30 Tage vor dem Bezugstag und nicht danach. Bezug ist das frühere
 * von `generated` und `now`, damit „neu“ nicht stehen bleibt, wenn der Index lange nicht neu entsteht.
 */
export function isNewEntry(added: string | undefined, generated: string, now: number): boolean {
  const addedAt = added ? Date.parse(`${added}T00:00:00Z`) : Number.NaN;
  if (!Number.isFinite(addedAt)) return false;
  const built = Date.parse(generated);
  const reference = Number.isFinite(built) ? Math.min(built, now) : now;
  const days = Math.floor(reference / DAY_MS) - addedAt / DAY_MS;
  return days >= 0 && days <= NEW_DAYS;
}

/** Update eines installierten Addons: Version und Release-Hinweise aus dem Katalog */
export interface AddonUpdate {
  version: string;
  notes: string | null;
}

/** Einträge passend zur Anfrage; ohne Kanal gilt für Installierte deren Kanal, sonst `stable` */
export function marketplaceEntries(
  loaded: LoadedCatalog[],
  installed: InstalledAddon[],
  query: MarketplaceQuery,
  context: { api: string; now: number },
): MarketplaceEntry[] {
  return uniqueEntries(loaded).flatMap((found) => {
    const addon = installed.find((a) => a.manifest.id === found.entry.id) ?? null;
    const channel = query.channel ?? channelOf(addon?.channel ?? null);
    const picked = releaseFor(found.entry, channel);
    if (!picked || !matches(found, picked.release, query)) return [];
    return [toEntry(found, picked, addon?.manifest.version ?? null, context)];
  });
}

/** Verfügbares Update eines installierten Addons in seinem Kanal (nur kompatible Releases) */
export function updateOf(
  loaded: LoadedCatalog[],
  addon: InstalledAddon,
  api: string,
): AddonUpdate | null {
  const found = uniqueEntries(loaded).find((f) => f.entry.id === addon.manifest.id);
  const picked = found && releaseFor(found.entry, channelOf(addon.channel));
  if (!picked) return null;
  const { status } = statusOf(picked.release, addon.manifest.version, api);
  if (status !== "update") return null;
  return { version: picked.release.version, notes: picked.release.notes || null };
}

function toEntry(
  found: FoundEntry,
  picked: { channel: CatalogChannel; release: CatalogRelease },
  installedVersion: string | null,
  { api, now }: { api: string; now: number },
): MarketplaceEntry {
  const { entry, catalog } = found;
  const { manifest, version } = picked.release;
  return {
    ...{ id: entry.id, catalog: catalog.id, tier: tierOf(found), channel: picked.channel, version },
    ...{ name: manifest.name, description: manifest.description, texts: manifest.texts },
    ...{ categories: manifest.categories, dependencies: manifest.dependencies },
    ...{ permissions: permissionsOf(manifest), engines: manifest.engines },
    ...{ homepage: entry.homepage, license: entry.license, installedVersion },
    isNew: isNewEntry(entry.added, found.generated, now),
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
