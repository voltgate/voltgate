// Geräte, Verbindungen und Verbraucher für Tests der Geräteseiten
import type {
  Asset,
  AssetOutlook,
  ConsumerStatus,
  DeviceInfo,
  DeviceTypeInfo,
  HouseInfo,
} from "@voltgate/sdk/schema";

/** Verbraucher im Technikraum an der Verbindung `d-<id>`, darf geschaltet werden */
export const assetInfo = (id: string, more: Partial<Asset> = {}): Asset => ({
  ...{ id, device: `d-${id}`, function: "consumer", name: id, icon: null, room: "technik" },
  ...{ circuit: null, switchable: true, capability: "switch@1", settings: {}, sort: 0, created: 0 },
  ...more,
});

export const deviceInfo = (id: string, more: Partial<DeviceInfo> = {}): DeviceInfo => ({
  ...{ id, addon: "shelly", type: "plug", name: id, enabled: true, created: 0, model: null },
  ...{ provides: ["switch@1", "meter.power@1"], identity: null },
  status: { state: "ok", message: null },
  ...more,
});

export const deviceType = (type: string, more: Partial<DeviceTypeInfo> = {}): DeviceTypeInfo => ({
  ...{ addon: "shelly", type, name: `shelly.type.${type}`, addonEnabled: true },
  ...{ provides: ["switch@1", "meter.power@1"], config: { fields: [] } },
  ...more,
});

export const consumerStatus = (id: string, more: Partial<ConsumerStatus> = {}): ConsumerStatus => ({
  ...{ id, name: id, kind: "switch", device: `d-${id}`, priority: 1, mode: "smart", on: false },
  ...{ power: 0, quality: "good", current: null, learnedPower: null, sessionEnergy: 0 },
  ...{ reason: null, reachable: true, manual: null, circuits: [], directive: null },
  ...{ threshold: null },
  ...more,
});

export const HOUSE: HouseInfo = {
  floors: [{ id: "kg", level: -1, name: null }],
  rooms: [
    { id: "technik", name: "Technikraum", floor: "kg", icon: "home", sort: 0 },
    { id: "garage", name: "Garage", floor: null, icon: "home", sort: 1 },
  ],
  circuits: [
    {
      ...{ id: "werkstatt", name: "Werkstatt", parent: null, meter: null, sort: 0 },
      ...{ maxCurrent: null, maxPower: null },
    },
  ],
  grid: {},
};

export const assetOutlook = (asset: string, more: Partial<AssetOutlook> = {}): AssetOutlook => ({
  ...{ asset, function: "consumer", from: 0, to: 86_400_000, switching: "allowed" },
  ...{ mode: "smart", manual: null, reason: null, threshold: null, battery: null },
  ...{ strategies: [], prices: null, pv: null, power: 2000 },
  ...more,
});
