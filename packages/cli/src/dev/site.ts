// Standardanlage aus Simulator-Geräten: Netz, PV, Speicher, Haus, Wallbox, Steckdose; Tarif, Prognose
// und Wetter als Dienste (legt der Core für Verbindungen mit nur anlagenweiten Capabilities selbst an)
import type { DevApi } from "./api.js";

interface PlannedAsset {
  type: string;
  function: "grid" | "producer" | "storage" | "consumer";
  name: string;
  switchable?: boolean;
  config?: Record<string, unknown>;
}

/** Kennung des Geräts aus dem Namen: `Netz` → `netz` usw. */
const ASSETS: PlannedAsset[] = [
  { type: "sim-grid", function: "grid", name: "Netz" },
  { type: "sim-pv", function: "producer", name: "PV", config: { kwp: 8 } },
  { type: "sim-battery", function: "storage", name: "Speicher", switchable: true },
  { type: "sim-house", function: "consumer", name: "Haus" },
  { type: "sim-charger", function: "consumer", name: "Wallbox", switchable: true },
  {
    ...{ type: "sim-switch", function: "consumer", name: "Steckdose", switchable: true },
    config: { power: 1500 },
  },
];

/** Verbindungen ohne Gerät (Dienste der ganzen Anlage) */
const SITE_WIDE = [
  { type: "sim-tariff", name: "Tarif", config: {} },
  { type: "sim-forecast", name: "PV-Prognose", config: { kwp: 8 } },
  { type: "sim-weather", name: "Wetter", config: {} },
];

function deviceOf(type: string, name: string, config: Record<string, unknown> = {}) {
  return { addon: "simulator", type, name, config };
}

/** Legt Verbindungen und Geräte an (startet den Simulator) */
export async function createStandardSite(api: DevApi): Promise<void> {
  for (const planned of ASSETS) {
    const { type, name, config } = planned;
    const asset = { function: planned.function, name, switchable: planned.switchable ?? false };
    const body = { device: deviceOf(type, name, config), assets: [asset] };
    await api.request("POST", "/api/v1/assets", body);
  }
  for (const { type, name, config } of SITE_WIDE)
    await api.request("POST", "/api/v1/devices", deviceOf(type, name, config));
  await api.request("PUT", "/api/v1/consumers/steckdose", { settings: { nominalPower: 1500 } });
}
