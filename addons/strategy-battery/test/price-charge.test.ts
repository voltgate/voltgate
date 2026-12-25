import { testStrategyImage, type TestImageInput } from "@voltgate/sdk/testing";
import type { ImageSlot, StrategyTargetInput } from "@voltgate/sdk/worker";
import { describe, expect, it } from "vitest";
import { PriceChargeStrategy } from "../src/price-charge.js";

const NOW = Date.UTC(2026, 0, 10, 12);
const HOUR = 3_600_000;
const PRICES: ImageSlot[] = [{ start: NOW - HOUR, end: NOW + HOUR, value: 8 }];

interface Plant {
  soc?: number;
  tariff?: ImageSlot[] | null;
}

function image({ soc = 50, tariff = PRICES }: Plant = {}) {
  const input: TestImageInput = {
    ts: NOW,
    tariff,
    nodes: [
      {
        id: "speicher",
        type: "storage",
        readings: { "battery@1/soc": soc, "battery.control@1/mode": "normal" },
      },
      { id: "wallbox", readings: { "charger@1/status": "charging" } },
    ],
    consumers: [{ id: "wallbox", kind: "charger", power: 7000 }],
  };
  return testStrategyImage(input);
}

const storage = (config: Record<string, unknown>): StrategyTargetInput => ({
  node: "speicher",
  type: "storage",
  config: { targetSoc: 80, ...config },
});

describe("strategy-battery: Netzladen nach Preis", () => {
  it("lädt unter der Preisgrenze aus dem Netz bis zum Ziel-SoC", () => {
    const strategy = new PriceChargeStrategy();
    const target = storage({ priceLimit: 10, targetSoc: 80 });
    expect(strategy.evaluate(image({ soc: 50 }), [target], NOW)).toEqual([
      expect.objectContaining({
        value: "charge",
        reason: {
          key: "strategy-battery.reason.gridCharge",
          params: { price: 8, soc: 50, target: 80 },
        },
      }),
    ]);
    expect(strategy.evaluate(image({ soc: 80 }), [target], NOW)).toEqual([]);
    expect(strategy.evaluate(image({ soc: 50 }), [storage({ priceLimit: 5 })], NOW)).toEqual([]);
    expect(strategy.evaluate(image({ soc: 50, tariff: null }), [target], NOW)).toEqual([]);
  });

  it("beginnt Netzladen erst 3 % unter dem Ziel und lädt dann bis zum Ziel", () => {
    const strategy = new PriceChargeStrategy();
    const target = storage({ priceLimit: 10, targetSoc: 80 });
    const run = (soc: number) =>
      strategy.evaluate(image({ soc }), [target], NOW).map((d) => d.value);
    expect(run(79)).toEqual([]);
    expect(run(77)).toEqual([]);
    expect(run(76)).toEqual(["charge"]);
    expect(run(79)).toEqual(["charge"]);
    expect(run(80)).toEqual([]);
    expect(run(79)).toEqual([]);
  });

  it("beendet laufendes Netzladen bei Preis über der Grenze, ohne Preis oder ohne Grenze", () => {
    const strategy = new PriceChargeStrategy();
    const target = storage({ priceLimit: 10, targetSoc: 80 });
    const charge = () =>
      expect(strategy.evaluate(image({ soc: 70 }), [target], NOW)).toHaveLength(1);
    charge();
    expect(strategy.evaluate(image({ soc: 79 }), [storage({ priceLimit: 5 })], NOW)).toEqual([]);
    // Der Zustand ist gelöscht: Bei 79 % beginnt kein neues Netzladen
    expect(strategy.evaluate(image({ soc: 79 }), [target], NOW)).toEqual([]);
    charge();
    expect(strategy.evaluate(image({ soc: 72, tariff: null }), [target], NOW)).toEqual([]);
    charge();
    expect(strategy.evaluate(image({ soc: 72 }), [storage({})], NOW)).toEqual([]);
  });

  it("ohne Netzladen keine Vorgabe, auch wenn die Wallbox lädt; Verbraucher-Ziele zählen nicht", () => {
    const strategy = new PriceChargeStrategy();
    // Halten übernimmt der Core über „Halten, solange läuft“ am Speicher
    expect(strategy.evaluate(image({ soc: 90 }), [storage({ priceLimit: 10 })], NOW)).toEqual([]);
    expect(strategy.evaluate(image({ soc: 50 }), [storage({})], NOW)).toEqual([]);
    const consumer: StrategyTargetInput = { node: "wallbox", type: "consumer", config: {} };
    expect(strategy.evaluate(image({ soc: 50 }), [consumer], NOW)).toEqual([]);
  });
});

describe("strategy-battery: Ausblick Netzladen nach Preis", () => {
  const CHEAP: ImageSlot[] = [
    { start: NOW - HOUR, end: NOW, value: 5 },
    { start: NOW, end: NOW + HOUR, value: 8 },
    { start: NOW + HOUR, end: NOW + 2 * HOUR, value: 30 },
    { start: NOW + 2 * HOUR, end: NOW + 3 * HOUR, value: 9 },
  ];

  it("Netzladen in den günstigen Slots unter dem Ziel, Kurzinfo mit Grenze und Ziel", () => {
    const strategy = new PriceChargeStrategy();
    const target = storage({ priceLimit: 10 });
    const outlook = strategy.outlook(target, image({ soc: 50, tariff: CHEAP }), NOW);
    const charge = { kind: "battery-mode", value: "charge" };
    expect(outlook).toEqual({
      slots: [
        { start: NOW, end: NOW + HOUR, ...charge },
        { start: NOW + 2 * HOUR, end: NOW + 3 * HOUR, ...charge },
      ],
      note: { key: "strategy-battery.outlook.charge", params: { limit: 10, goal: 80 } },
    });
    expect(strategy.outlook(target, image({ soc: 85, tariff: CHEAP }), NOW).slots).toEqual([]);
    const charging = storage({ priceLimit: 15, targetSoc: 90 });
    expect(strategy.outlook(charging, image({ tariff: CHEAP }), NOW).note).toEqual({
      key: "strategy-battery.outlook.charge",
      params: { limit: 15, goal: 90 },
    });
    expect(strategy.outlook(storage({}), image({ tariff: CHEAP }), NOW)).toEqual({
      slots: [],
      note: null,
    });
  });
});
