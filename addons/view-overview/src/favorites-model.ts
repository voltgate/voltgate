// Zeilen der Übersicht ohne DOM: Favoriten („Favoriten & Aktiv“), für User „Meine Geräte“ und
// „Andere Geräte“, dazu „Außerdem an“ und der Vorname für „Hallo …“
import type { Asset, ConsumerStatus, LiveNode, SiteLive } from "@voltgate/sdk/schema";
import { IDLE_POWER, isMetered } from "./kpis.js";

/** Was eine Zeile vom Gerät braucht (auch aus einem Verbraucher, solange die Geräte laden) */
export type RowAsset = Pick<Asset, "id" | "name" | "function" | "icon" | "room">;

/** Eine Zeile: Gerät mit Zustand der Regelung (Verbraucher) und Live-Wert */
export interface DeviceRowData {
  asset: RowAsset;
  consumer?: ConsumerStatus;
  node?: LiveNode;
}

/** Live-Daten der Zeilen nach ID */
export interface RowSources {
  consumers: readonly ConsumerStatus[];
  live: SiteLive | undefined;
}

/** Darf die Sitzung das Gerät schalten? (`ctx.canSwitch`) */
export type CanSwitch = (id: string) => boolean;

export function rowOf(asset: RowAsset, sources: RowSources): DeviceRowData {
  const consumer = sources.consumers.find((each) => each.id === asset.id);
  const node = sources.live?.nodes.find((each) => each.id === asset.id);
  return { asset, ...(consumer && { consumer }), ...(node && { node }) };
}

/** Favoriten in der Reihenfolge des Setzens; Dienste und entfernte Geräte fallen weg */
export function favoriteRows(
  assets: readonly Asset[],
  favorites: readonly string[],
  sources: RowSources,
): DeviceRowData[] {
  const byId = new Map(assets.map((asset) => [asset.id, asset]));
  return favorites
    .map((id) => byId.get(id))
    .filter((asset): asset is Asset => asset !== undefined && asset.function !== "service")
    .map((asset) => rowOf(asset, sources));
}

/** Geregelte Verbraucher nach Priorität (Zähler ohne Schalter stehen unter „Außerdem an“) */
export function controlledConsumers(consumers: readonly ConsumerStatus[]): ConsumerStatus[] {
  return consumers.filter((each) => each.kind !== "meter").sort((a, b) => a.priority - b.priority);
}

/** Ohne Favoriten: geregelte Verbraucher als Zeilen (Gerät aus der Liste, sonst aus dem Verbraucher) */
export function controlledRows(assets: readonly Asset[], sources: RowSources): DeviceRowData[] {
  return controlledConsumers(sources.consumers).map((consumer) => {
    const fallback = { ...consumer, function: "consumer" as const, icon: null, room: null };
    const asset = assets.find((each) => each.id === consumer.id) ?? fallback;
    return rowOf({ ...asset }, sources);
  });
}

/** „Meine Geräte“: was die Sitzung schalten darf, eigene Favoriten zuerst, dann nach Priorität */
export function myDevices(
  assets: readonly Asset[],
  canSwitch: CanSwitch,
  favorites: readonly string[],
  consumers: readonly ConsumerStatus[],
): Asset[] {
  const priority = (id: string) =>
    consumers.find((each) => each.id === id)?.priority ?? Number.MAX_SAFE_INTEGER;
  const rank = (id: string) => {
    const index = favorites.indexOf(id);
    return index === -1 ? favorites.length : index;
  };
  return assets
    .filter((asset) => canSwitch(asset.id))
    .sort((a, b) => rank(a.id) - rank(b.id) || priority(a.id) - priority(b.id));
}

/**
 * „Andere Geräte“: eigene Favoriten ohne Freigabe, dann laufende Verbraucher (ab 1 W) ohne
 * Freigabe, absteigend nach Leistung; jedes Gerät einmal
 */
export function otherDevices(
  assets: readonly Asset[],
  canSwitch: CanSwitch,
  favorites: readonly string[],
  live: SiteLive | undefined,
): Asset[] {
  const power = (id: string) => live?.nodes.find((node) => node.id === id)?.power ?? 0;
  const open = assets.filter((asset) => asset.function !== "service" && !canSwitch(asset.id));
  const favored = favorites.flatMap((id) => open.filter((asset) => asset.id === id));
  const running = open
    .filter((asset) => asset.function === "consumer" && power(asset.id) >= IDLE_POWER)
    .filter((asset) => !favorites.includes(asset.id))
    .sort((a, b) => power(b.id) - power(a.id));
  return [...favored, ...running];
}

/** Die größten Messpunkte (auch Kreise mit Zähler) und übrigen Verbraucher, absteigend */
export function othersOn(live: SiteLive | undefined, shown: readonly string[], limit: number) {
  return (live?.nodes ?? [])
    .filter((node) => isMetered(node) || node.type === "consumer")
    .filter((node) => !shown.includes(node.id) && (node.power ?? 0) >= IDLE_POWER)
    .sort((a, b) => (b.power ?? 0) - (a.power ?? 0))
    .slice(0, limit);
}

/** Erstes Wort des Namens („Jonas Keller“ → „Jonas“) */
export function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] || name;
}
