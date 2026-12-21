// Zeilen der Übersicht ohne DOM: „Favoriten & Aktiv“ (oben Favoriten bzw. geregelte Verbraucher,
// darunter die übrigen laufenden Verbraucher), das Einpassen in die Höhe der Karte samt „Außerdem an“
// und der Vorname für „Hallo …“
import type { Asset, ConsumerStatus, LiveNode, SiteLive } from "@voltgate/sdk/schema";
import { IDLE_POWER } from "./kpis.js";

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

/** Unter der Linie: laufende Verbraucher (ab 1 W), die oben nicht stehen, absteigend nach Leistung */
export function runningDevices(
  assets: readonly Asset[],
  pinned: readonly string[],
  live: SiteLive | undefined,
): Asset[] {
  const power = (id: string) => live?.nodes.find((node) => node.id === id)?.power ?? 0;
  return assets
    .filter((asset) => asset.function === "consumer" && !pinned.includes(asset.id))
    .filter((asset) => power(asset.id) >= IDLE_POWER)
    .sort((a, b) => power(b.id) - power(a.id));
}

/** Eingepasste Zeilen: oben, darunter aktiv, der Rest der aktiven für „Außerdem an“ */
export interface FittedRows<T> {
  top: T[];
  active: T[];
  others: T[];
  /** Zeilen oben ohne Platz (für „Alle Favoriten“) */
  hiddenTop: number;
}

/**
 * Passt die Zeilen in `capacity` Plätze: Passt alles, stehen alle als Zeile. Sonst belegt „Außerdem
 * an“ einen Platz; die übrigen gehen zuerst an die Zeilen oben, dann an die aktiven
 */
export function fitRows<T>(
  top: readonly T[],
  active: readonly T[],
  capacity: number,
): FittedRows<T> {
  if (top.length + active.length <= capacity) {
    return { top: [...top], active: [...active], others: [], hiddenTop: 0 };
  }
  const slots = Math.max(capacity - 1, 0);
  const shownTop = top.slice(0, slots);
  const shownActive = active.slice(0, slots - shownTop.length);
  const others = active.slice(shownActive.length);
  return { top: shownTop, active: shownActive, others, hiddenTop: top.length - shownTop.length };
}

/** Erstes Wort des Namens („Jonas Keller“ → „Jonas“) */
export function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] || name;
}
