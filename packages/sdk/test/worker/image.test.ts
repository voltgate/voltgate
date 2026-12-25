import { describe, expect, it } from "vitest";
import { testStrategyImage } from "../../src/testing/index.js";
import { chargerMaxPower, chargerMinPower, storageOf } from "../../src/worker.js";

const NODE = { id: "wallbox" };
const charger = (readings: Record<string, unknown>) => ({ ...NODE, readings });

describe("chargerMinPower/chargerMaxPower", () => {
  it("lesen die Grenzen aus ImageConsumer.charger", () => {
    const image = testStrategyImage({
      nodes: [charger({ "charger@1/minCurrent": 6, "charger@1/maxCurrent": 32 })],
      consumers: [
        { id: "wallbox", kind: "charger", charger: { phases: 1, minPower: 1380, maxPower: 3000 } },
      ],
    });
    expect(chargerMinPower(image, "wallbox")).toBe(1380);
    expect(chargerMaxPower(image, "wallbox")).toBe(3000);
  });

  it("null: Wallbox nicht erreichbar", () => {
    const image = testStrategyImage({
      nodes: [charger({ "charger@1/minCurrent": 6, "charger@1/maxCurrent": 16 })],
      consumers: [{ id: "wallbox", kind: "charger", reachable: false, charger: null }],
    });
    expect(chargerMinPower(image, "wallbox")).toBeNull();
    expect(chargerMaxPower(image, "wallbox")).toBeNull();
  });

  it("älterer Core ohne Feld: aus den Messwerten mit 3 Phasen, nur Werte mit good", () => {
    const stale = { value: 16, quality: "stale", ts: 0 };
    const image = testStrategyImage({
      nodes: [charger({ "charger@1/minCurrent": 6, "charger@1/maxCurrent": stale })],
      consumers: [{ id: "wallbox", kind: "charger" }],
    });
    expect(chargerMinPower(image, "wallbox")).toBe(6 * 230 * 3);
    expect(chargerMaxPower(image, "wallbox")).toBeNull();
    const onePhase = testStrategyImage({
      nodes: [charger({ "charger@1/minCurrent": 6, "charger.phases@1/phases": 1 })],
    });
    expect(chargerMinPower(onePhase, "wallbox")).toBe(1380);
  });

  it("testStrategyImage übernimmt charger", () => {
    const bounds = { phases: 3, minPower: 4140, maxPower: 11_040 };
    const image = testStrategyImage({ consumers: [{ id: "wallbox", charger: bounds }] });
    expect(image.consumers[0]?.charger).toEqual(bounds);
    expect(testStrategyImage({ consumers: [{ id: "x" }] }).consumers[0]).not.toHaveProperty(
      "charger",
    );
  });
});

describe("storageOf", () => {
  it("Felder am Speicher gehen vor; Kapazität in Wh", () => {
    const image = testStrategyImage({
      nodes: [
        {
          ...{ id: "speicher", type: "storage" },
          readings: { "battery@1/capacity": 10_000, "battery@1/reserveSoc": 20 },
          settings: {
            ...{ holdWhile: ["wallbox"], capacity: 7.5, reserveSoc: 15 },
            ...{ chargePower: 4000, priorityUntilSoc: 30 },
          },
        },
      ],
    });
    expect(storageOf(image, "speicher")).toEqual({
      ...{ holdWhile: ["wallbox"], capacityWh: 7500, reserveSoc: 15 },
      ...{ chargePower: 4000, priorityUntilSoc: 30 },
    });
  });

  it("ohne Felder die Werte des Geräts (nur good), sonst die Defaults", () => {
    const reported = testStrategyImage({
      nodes: [
        {
          ...{ id: "speicher", type: "storage" },
          readings: { "battery@1/capacity": 10_000, "battery@1/reserveSoc": 20 },
        },
      ],
    });
    expect(storageOf(reported, "speicher")).toEqual({
      ...{ holdWhile: [], capacityWh: 10_000, reserveSoc: 20 },
      ...{ chargePower: 3000, priorityUntilSoc: 50 },
    });
    const stale = { value: 20, quality: "stale", ts: 0 } as const;
    const nothing = testStrategyImage({
      nodes: [{ id: "speicher", type: "storage", readings: { "battery@1/reserveSoc": stale } }],
    });
    expect(storageOf(nothing, "speicher")).toMatchObject({ capacityWh: null, reserveSoc: 10 });
    expect(storageOf(nothing, "weg")).toMatchObject({ holdWhile: [], capacityWh: null });
  });
});
