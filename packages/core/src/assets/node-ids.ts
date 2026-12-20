// Kennungen der Knoten: Geräte und Stromkreise teilen sich einen Namensraum (Knoten des abgeleiteten
// Baums); `grid` (Netzknoten ohne Netz-Gerät) und `new` (Route `#/devices/new`) sind reserviert
import { uniqueSlug } from "../devices/device-store.js";
import type { HouseRepo } from "../house/house-repo.js";
import type { AssetRepo } from "./asset-repo.js";

export const RESERVED_NODE_IDS: readonly string[] = ["grid", "new"];

/** Geräte und Stromkreise, die Knoten des Baums werden */
export interface NodeRepos {
  assets: Pick<AssetRepo, "list">;
  house: Pick<HouseRepo, "circuits">;
}

function nodesOf({ assets, house }: NodeRepos): { id: string; sort: number }[] {
  return [...assets.list(), ...house.circuits()];
}

/** Freie Kennung für ein Gerät oder einen Stromkreis aus dem Namen */
export function uniqueNodeId(repos: NodeRepos, name: string): string {
  const taken = new Set([...RESERVED_NODE_IDS, ...nodesOf(repos).map((node) => node.id)]);
  return uniqueSlug(name, (id) => taken.has(id), "node");
}

/** Nächste Position in der gemeinsamen Reihenfolge von Geräten und Stromkreisen */
export function nextNodeSort(repos: NodeRepos): number {
  const sorts = nodesOf(repos).map((node) => node.sort);
  return sorts.length === 0 ? 0 : Math.max(...sorts) + 1;
}
