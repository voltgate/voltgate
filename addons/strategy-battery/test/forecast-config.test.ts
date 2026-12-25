import { testStrategyImage } from "@voltgate/sdk/testing";
import { describe, expect, it } from "vitest";
import { capacityOf, forecastConfigOf, profileKeys } from "../src/forecast-config.js";

describe("forecastConfigOf", () => {
  it("Defaults ohne Werte", () => {
    expect(forecastConfigOf({})).toEqual({
      ...{ maxSoc: 90, exclude: [], reserveSoc: 10, chargePower: 3000 },
      ...{ capacityWh: null, efficiency: 0.85, historyDays: 28, saveForLater: true },
    });
  });

  it("begrenzt die Werte und rechnet kWh in Wh", () => {
    const config = forecastConfigOf({
      ...{ maxSoc: 120, reserveSoc: -5, chargePower: 10, efficiency: 30, historyDays: 45 },
      ...{ capacity: 9.5, exclude: ["wallbox"] },
    });
    expect(config).toMatchObject({
      ...{ maxSoc: 100, reserveSoc: 0, chargePower: 100, efficiency: 0.5, historyDays: 30 },
      ...{ capacityWh: 9500, exclude: ["wallbox"] },
    });
  });
});

describe("capacityOf", () => {
  const image = testStrategyImage({
    nodes: [
      { id: "speicher", type: "storage", readings: { "battery@1/capacity": 10_000 } },
      { id: "ohne", type: "storage" },
    ],
  });

  it("Feld vor dem Wert des Geräts, ohne beides null", () => {
    expect(capacityOf(image, "speicher", forecastConfigOf({}))).toBe(10_000);
    expect(capacityOf(image, "speicher", forecastConfigOf({ capacity: 5 }))).toBe(5000);
    expect(capacityOf(image, "ohne", forecastConfigOf({}))).toBeNull();
  });
});

describe("profileKeys", () => {
  it("home.power und alle Verbraucher außer den ausgenommenen, sortiert", () => {
    const image = testStrategyImage({
      nodes: [
        { id: "wallbox" },
        { id: "heizstab" },
        { id: "boiler" },
        { id: "speicher", type: "storage" },
        { id: "pv", type: "producer" },
      ],
    });
    expect(profileKeys(image, ["wallbox"])).toEqual([
      "home.power",
      "consumer:boiler.power",
      "consumer:heizstab.power",
    ]);
  });
});
