// Eigenschaften eines Speichers: Feld, sonst Gerät, sonst Default
import { describe, expect, it } from "vitest";
import { resolveStorageSettings } from "../../src/internal/storage-settings.js";

describe("resolveStorageSettings", () => {
  it("ohne Felder und Gerät die Defaults, Kapazität null", () => {
    expect(resolveStorageSettings({})).toEqual({
      ...{ holdWhile: [], capacityWh: null, capacitySource: "default", keepReserve: false },
      ...{ reserveSoc: 10, reserveSource: "default", chargePower: 3000, priorityUntilSoc: 50 },
    });
  });

  it("das Feld geht dem Gerät vor, Kapazität in Wh", () => {
    const settings = {
      ...{ holdWhile: ["wallbox"], capacity: 9.5, reserveSoc: 0 },
      ...{ chargePower: 4000, priorityUntilSoc: 0, keepReserve: true },
    };
    expect(resolveStorageSettings(settings, { capacity: 12_000, reserveSoc: 20 })).toEqual({
      ...{ holdWhile: ["wallbox"], capacityWh: 9500, capacitySource: "field", keepReserve: true },
      ...{ reserveSoc: 0, reserveSource: "field", chargePower: 4000, priorityUntilSoc: 0 },
    });
  });

  it("ohne Feld der Wert des Geräts, auch eine Reserve von 0 %", () => {
    expect(resolveStorageSettings({}, { capacity: 12_000, reserveSoc: 0 })).toMatchObject({
      ...{ capacityWh: 12_000, capacitySource: "device" },
      ...{ reserveSoc: 0, reserveSource: "device" },
    });
  });

  it("Kapazität 0 vom Gerät und null zählen nicht", () => {
    expect(resolveStorageSettings({}, { capacity: 0, reserveSoc: null })).toMatchObject({
      ...{ capacityWh: null, capacitySource: "default" },
      ...{ reserveSoc: 10, reserveSource: "default" },
    });
  });

  it("ungültige Typen gelten als nicht gesetzt", () => {
    const settings = {
      ...{ holdWhile: "wallbox", capacity: "10", reserveSoc: Number.NaN },
      ...{ chargePower: null, priorityUntilSoc: Number.POSITIVE_INFINITY, keepReserve: "true" },
    };
    expect(resolveStorageSettings(settings, { capacity: 8000 })).toEqual({
      ...{ holdWhile: [], capacityWh: 8000, capacitySource: "device", keepReserve: false },
      ...{ reserveSoc: 10, reserveSource: "default", chargePower: 3000, priorityUntilSoc: 50 },
    });
  });
});
