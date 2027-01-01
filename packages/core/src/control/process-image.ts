// Prozessabbild: friert zu Zyklusbeginn die Datenpunkte aller Anlagenknoten ein (Wert, Qualität,
// Zeitstempel). Alle Schritte eines Zyklus lesen nur daraus.
import type { DatapointEntry, LiveNode, Quality, SiteNode } from "@voltgate/sdk/schema";
import type { DeviceManager } from "../devices/device-manager.js";

/** Capabilities, die die Regelung liest */
export const CONTROL_CAPABILITIES = [
  "meter.power@1",
  "switch@1",
  "charger@1",
  "charger.phases@1",
  "battery@1",
  "battery.control@1",
] as const;

export interface Reading {
  readonly value: unknown;
  readonly quality: Quality;
  readonly ts: number;
}

/** Werte eines Knotens nach `<capability>/<key>` */
export type NodeReadings = ReadonlyMap<string, Reading>;

export interface ProcessImage {
  readonly ts: number;
  readonly nodes: ReadonlyMap<string, NodeReadings>;
}

/** Liefert alle Datenpunkte eines Geräts und einer Capability */
export type ReadEntries = (device: string, capability: string) => DatapointEntry[];

/** Liest aus den Datenpunkten der Geräte */
export function readerOf(devices: Pick<DeviceManager, "datapoints">): ReadEntries {
  return (device, capability) => devices.datapoints.entries({ device, capability });
}

/** Gemeldeter Ladestrom einer Wallbox [A]; `null` ohne Wert mit Qualität `good` */
export function chargerCurrentOf(
  devices: Pick<DeviceManager, "datapoints">,
  device: string,
): number | null {
  const entry = readerOf(devices)(device, "charger@1").find((each) => each.key === "current");
  return entry?.quality === "good" && typeof entry.value === "number" ? entry.value : null;
}

export function buildImage(
  nodes: readonly SiteNode[],
  read: ReadEntries,
  ts: number,
): ProcessImage {
  const image = new Map<string, NodeReadings>();
  for (const node of nodes) {
    if (node.device !== undefined) image.set(node.id, readNode(node.device, read));
  }
  return Object.freeze({ ts, nodes: image });
}

function readNode(device: string, read: ReadEntries): NodeReadings {
  const readings = new Map<string, Reading>();
  for (const capability of CONTROL_CAPABILITIES) {
    for (const entry of read(device, capability)) {
      const reading = { value: entry.value, quality: entry.quality, ts: entry.ts };
      readings.set(`${capability}/${entry.key}`, Object.freeze(reading));
    }
  }
  return readings;
}

/** Wert eines Knotens oder `undefined` */
export function readingOf(
  image: ProcessImage,
  node: string,
  capability: string,
  key: string,
): Reading | undefined {
  return image.nodes.get(node)?.get(`${capability}/${key}`);
}

/** Zahl eines Knotens (Qualität egal) oder `null` */
export function numberOf(
  image: ProcessImage,
  node: string,
  capability: string,
  key: string,
): number | null {
  const value = readingOf(image, node, capability, key)?.value;
  return typeof value === "number" ? value : null;
}

/** Zahl eines Knotens mit Qualität `good`, sonst `null` */
export function goodNumberOf(
  image: ProcessImage,
  node: string,
  capability: string,
  key: string,
): number | null {
  const reading = readingOf(image, node, capability, key);
  return reading?.quality === "good" && typeof reading.value === "number" ? reading.value : null;
}

/** Leistung eines Knotens für die Summen des SDK (`liveTotal`, `liveConsumption`) */
export function liveNodeOf(image: ProcessImage, node: SiteNode): LiveNode {
  const capability = node.type === "storage" ? "battery@1" : "meter.power@1";
  const { id, type, name, parent } = node;
  const quality = readingOf(image, id, capability, "power")?.quality ?? null;
  return { id, type, name, parent, power: numberOf(image, id, capability, "power"), quality };
}
