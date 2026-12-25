import { testStrategyImage } from "@voltgate/sdk/testing";
import { describe, expect, it } from "vitest";
import { forecastConfigOf, profileKeys } from "../src/forecast-config.js";

describe("forecastConfigOf", () => {
  it("Defaults ohne Werte", () => {
    expect(forecastConfigOf({})).toEqual({
      ...{ maxSoc: 90, historyDays: 28, saveForLater: true },
    });
  });

  it("begrenzt die Werte; Eigenschaften des Speichers und alte Felder gehören nicht zur Config", () => {
    const config = forecastConfigOf({
      ...{ maxSoc: 120, historyDays: 45, exclude: ["wallbox"] },
      ...{ reserveSoc: 30, capacity: 9.5, efficiency: 50, holdWhile: ["wallbox"] },
    });
    expect(config).toEqual({
      ...{ maxSoc: 100, historyDays: 30, saveForLater: true },
    });
  });
});

describe("profileKeys", () => {
  const nodes = (settings?: Record<string, unknown>) =>
    testStrategyImage({
      nodes: [
        { id: "wallbox" },
        { id: "heizstab" },
        { id: "boiler" },
        { id: "speicher", type: "storage", ...(settings ? { settings } : {}) },
        { id: "pv", type: "producer" },
      ],
    });

  it("home.power und alle Verbraucher außer denen aus „Halten, solange läuft“, sortiert", () => {
    expect(profileKeys(nodes({ holdWhile: ["wallbox"] }), "speicher")).toEqual([
      "home.power",
      "consumer:boiler.power",
      "consumer:heizstab.power",
    ]);
  });

  it("ohne Liste am Speicher (oder bei älteren Cores ohne settings) alle Verbraucher", () => {
    expect(profileKeys(nodes(), "speicher")).toEqual([
      "home.power",
      "consumer:boiler.power",
      "consumer:heizstab.power",
      "consumer:wallbox.power",
    ]);
  });
});
