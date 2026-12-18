// Geladene Kataloge in fester Reihenfolge (offiziell zuerst) und die Suche nach Einträgen darin
import { compareVersions } from "@voltgate/sdk/internal";
import type {
  AddonTier,
  CatalogChannel,
  CatalogIndex,
  CatalogIndexEntry,
  CatalogRelease,
} from "@voltgate/sdk/schema";
import type { CatalogRecord } from "./catalogs-repo.js";

export interface LoadedCatalog {
  catalog: CatalogRecord;
  index: CatalogIndex;
}

export interface FoundEntry {
  catalog: CatalogRecord;
  entry: CatalogIndexEntry;
  /** `generated` des Index, aus dem der Eintrag stammt */
  generated: string;
}

/** Erster Treffer; ein bevorzugter Katalog (Herkunft eines installierten Addons) geht vor */
export function findEntry(
  loaded: LoadedCatalog[],
  id: string,
  preferred: string | null = null,
): FoundEntry | null {
  const ordered = preferred
    ? [...loaded.filter((l) => l.catalog.id === preferred), ...loaded]
    : loaded;
  for (const { catalog, index } of ordered) {
    const entry = index.entries.find((e) => e.id === id);
    if (entry) return { catalog, entry, generated: index.generated };
  }
  return null;
}

/** Alle Einträge, je Id nur der erste (offiziell vor fremden Katalogen) */
export function uniqueEntries(loaded: LoadedCatalog[]): FoundEntry[] {
  const seen = new Set<string>();
  return loaded.flatMap(({ catalog, index }) =>
    index.entries.flatMap((entry) => {
      if (seen.has(entry.id)) return [];
      seen.add(entry.id);
      return [{ catalog, entry, generated: index.generated }];
    }),
  );
}

/** `beta` nimmt das neuere aus Beta und Stable, `stable` nur Stable */
export function releaseFor(
  entry: CatalogIndexEntry,
  channel: CatalogChannel,
): { channel: CatalogChannel; release: CatalogRelease } | null {
  const { stable, beta } = entry.channels;
  if (channel === "beta" && beta && (!stable || compareVersions(beta.version, stable.version) > 0))
    return { channel: "beta", release: beta };
  return stable ? { channel: "stable", release: stable } : null;
}

/** Stufe eines Eintrags: aus dem offiziellen Katalog wie angegeben, sonst `third-party` */
export function tierOf(found: FoundEntry): AddonTier {
  return found.catalog.tier === "official" ? found.entry.tier : "third-party";
}

/** Kanal eines installierten Addons für Updates (`stable`, wenn keiner gewählt ist) */
export function channelOf(channel: string | null): CatalogChannel {
  return channel === "beta" ? "beta" : "stable";
}
