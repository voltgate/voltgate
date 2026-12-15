// Standardanlage aus Simulator-Geräten: Netz, PV, Speicher, Haus, Wallbox, Steckdose; Tarif und Prognose
import type { DevApi } from "./api.js";

interface PlannedNode {
  id: string;
  type: "grid" | "producer" | "storage" | "consumer";
  device: string;
  capability: string;
  name: string;
  config?: Record<string, unknown>;
}

const NODES: PlannedNode[] = [
  { id: "netz", type: "grid", device: "sim-grid", capability: "meter.power@1", name: "Netz" },
  {
    ...{ id: "pv", type: "producer", device: "sim-pv", capability: "meter.power@1" },
    ...{ name: "PV", config: { kwp: 8 } },
  },
  {
    ...{ id: "speicher", type: "storage", device: "sim-battery", capability: "battery@1" },
    name: "Speicher",
  },
  { id: "haus", type: "consumer", device: "sim-house", capability: "meter.power@1", name: "Haus" },
  {
    ...{ id: "wallbox", type: "consumer", device: "sim-charger", capability: "charger@1" },
    name: "Wallbox",
  },
  {
    ...{ id: "steckdose", type: "consumer", device: "sim-switch", capability: "switch@1" },
    ...{ name: "Steckdose", config: { power: 1500 } },
  },
];

/** Geräte ohne Knoten (gelten für die ganze Anlage) */
const SITE_WIDE = [
  { type: "sim-tariff", name: "Tarif", config: {} },
  { type: "sim-forecast", name: "PV-Prognose", config: { kwp: 8 } },
];

async function createDevice(api: DevApi, type: string, name: string, config = {}): Promise<string> {
  const body = { addon: "simulator", type, name, config };
  return (await api.request<{ id: string }>("POST", "/api/v1/devices", body)).id;
}

/** Legt die Geräte an (startet den Simulator) und speichert den Anlagenbaum */
export async function createStandardSite(api: DevApi): Promise<void> {
  const nodes = [];
  for (const node of NODES) {
    const device = await createDevice(api, node.device, node.name, node.config);
    const parent = node.type === "grid" ? null : "netz";
    const { id, type, name, capability } = node;
    nodes.push({ id, type, name, parent, device, capability, settings: {} });
  }
  for (const device of SITE_WIDE) await createDevice(api, device.type, device.name, device.config);
  await api.request("PUT", "/api/v1/site", { version: 0, nodes });
  await api.request("PUT", "/api/v1/consumers/steckdose", { settings: { nominalPower: 1500 } });
}
