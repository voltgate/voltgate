// Lesansicht der Karte „Regelung“ eines Speichers
import { describe, expect, it } from "vitest";
import { storageRows, type StorageView } from "../src/pages/devices/storage-model.js";

const t = (key: string, params?: Record<string, unknown>) =>
  key === "shell.devices.control.fromDevice"
    ? `${String(params?.value)} (vom Gerät)`
    : key.replace("core.control.field.", "");
const NAMES = new Map([
  ["wallbox", "Wallbox"],
  ["heizstab", "Heizstab"],
]);

const view = (extra: Partial<StorageView>): StorageView => ({
  ...{ settings: {}, names: NAMES, readings: {}, t, locale: "de" },
  ...extra,
});

const values = (extra: Partial<StorageView>) =>
  Object.fromEntries(storageRows(view(extra)).map((row) => [row.key, row.value]));

describe("storageRows", () => {
  it("Defaults und ohne Liste „–“; Bezeichnung aus dem Schema", () => {
    expect(storageRows(view({}))[0]).toEqual({
      key: "priorityUntilSoc",
      label: "priorityUntilSoc",
      value: "50 %",
    });
    expect(values({})).toEqual({
      ...{ priorityUntilSoc: "50 %", holdWhile: "–", capacity: "–" },
      ...{ reserveSoc: "10 %", chargePower: "3000 W" },
    });
  });

  it("Liste als Namen mit Komma, unbekannte IDs als ID", () => {
    const settings = { priorityUntilSoc: 30, holdWhile: ["wallbox", "heizstab", "x"] };
    expect(values({ settings })).toMatchObject({
      priorityUntilSoc: "30 %",
      holdWhile: "Wallbox, Heizstab, x",
    });
  });

  it("Werte des Geräts mit „(vom Gerät)“, Kapazität in kWh; das Feld geht vor", () => {
    const readings = { "battery@1/capacity": 10_000, "battery@1/reserveSoc": 20 };
    expect(values({ readings })).toMatchObject({
      capacity: "10 kWh (vom Gerät)",
      reserveSoc: "20 % (vom Gerät)",
    });
    const settings = { capacity: 9.5, reserveSoc: 15, chargePower: 4000 };
    expect(values({ readings, settings })).toMatchObject({
      ...{ capacity: "9,5 kWh", reserveSoc: "15 %", chargePower: "4000 W" },
    });
  });
});
