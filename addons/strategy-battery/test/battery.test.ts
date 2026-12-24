import { testStrategyImage, type TestImageInput } from "@voltgate/sdk/testing";
import type { ImageConsumer, ImageSlot, StrategyTargetInput } from "@voltgate/sdk/worker";
import { describe, expect, it } from "vitest";
import { BatteryStrategy, socOf } from "../src/battery.js";

const NOW = Date.UTC(2026, 0, 10, 12);
const HOUR = 3_600_000;
const PRICES: ImageSlot[] = [{ start: NOW - HOUR, end: NOW + HOUR, value: 8 }];

interface Plant {
  soc?: number;
  wallbox?: Partial<ImageConsumer> & { status?: string };
  tariff?: ImageSlot[] | null;
}

function image({ soc = 50, wallbox = {}, tariff = PRICES }: Plant = {}) {
  const { status = "connected", ...consumer } = wallbox;
  const input: TestImageInput = {
    ts: NOW,
    tariff,
    nodes: [
      {
        id: "speicher",
        type: "storage",
        readings: { "battery@1/soc": soc, "battery.control@1/mode": "normal" },
      },
      { id: "wallbox", readings: { "charger@1/status": status } },
      { id: "heizstab" },
    ],
    consumers: [
      { id: "wallbox", kind: "charger", power: 0, ...consumer },
      { id: "heizstab", kind: "switch", power: 0 },
    ],
  };
  return testStrategyImage(input);
}

const storage = (config: Record<string, unknown>): StrategyTargetInput => ({
  node: "speicher",
  type: "storage",
  config: { targetSoc: 80, ...config },
});
const heater = (config: Record<string, unknown> = {}): StrategyTargetInput => ({
  node: "heizstab",
  type: "consumer",
  config: { onAboveSoc: 90, offBelowSoc: 60, ...config },
});

describe("strategy-battery: Speicher", () => {
  it("hält den Speicher, solange die Wallbox lädt", () => {
    const strategy = new BatteryStrategy();
    const target = storage({ holdWhile: ["wallbox"] });
    expect(
      strategy.evaluate(image({ wallbox: { status: "charging", power: 7000 } }), [target], NOW),
    ).toEqual([
      {
        target: "speicher",
        kind: "battery-mode",
        value: "hold",
        until: NOW + 60_000,
        reason: { key: "strategy-battery.reason.hold", params: { consumer: "wallbox" } },
      },
    ]);
    // Angeschlossen, aber ohne Ladung: keine Vorgabe (Core setzt `normal`)
    expect(strategy.evaluate(image({ wallbox: { power: 0 } }), [target], NOW)).toEqual([]);
  });

  it("zählt Verbraucher ohne Ladestatus über Leistung bzw. Schaltzustand", () => {
    const strategy = new BatteryStrategy();
    const target = storage({ holdWhile: ["heizstab"] });
    const running = (consumer: Partial<ImageConsumer>) => {
      const img = image();
      img.consumers[1] = { ...img.consumers[1], ...consumer };
      return strategy.evaluate(img, [target], NOW).length > 0;
    };
    expect(running({ power: 2000 })).toBe(true);
    expect(running({ power: 80 })).toBe(false);
    expect(running({ power: null, on: true })).toBe(true);
    expect(running({ power: null, on: false })).toBe(false);
  });

  it("lädt unter der Preisgrenze aus dem Netz bis zum Ziel-SoC", () => {
    const strategy = new BatteryStrategy();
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
    const strategy = new BatteryStrategy();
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
    const strategy = new BatteryStrategy();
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

  it("halten geht vor Netzladen", () => {
    const target = storage({ holdWhile: ["wallbox"], priceLimit: 10 });
    const result = new BatteryStrategy().evaluate(
      image({ wallbox: { status: "charging" } }),
      [target],
      NOW,
    );
    expect(result.map((directive) => directive.value)).toEqual(["hold"]);
  });
});

describe("strategy-battery: Verbraucher nach Ladestand", () => {
  it("schaltet ab onAboveSoc ein und hält bis unter offBelowSoc (Hysterese)", () => {
    const strategy = new BatteryStrategy();
    const run = (soc: number) => strategy.evaluate(image({ soc }), [heater()], NOW);
    expect(run(85)).toEqual([]);
    expect(run(90)).toEqual([
      {
        target: "heizstab",
        kind: "force-on",
        until: NOW + 60_000,
        reason: { key: "strategy-battery.reason.socAbove", params: { soc: 90, off: 60 } },
      },
    ]);
    expect(run(70)).toHaveLength(1);
    expect(run(60)).toHaveLength(1);
    expect(run(59)).toEqual([]);
    expect(run(85)).toEqual([]);
  });

  it("hält mindestens 5 % Abstand, auch wenn offBelowSoc ≥ onAboveSoc", () => {
    const strategy = new BatteryStrategy();
    const target = heater({ onAboveSoc: 80, offBelowSoc: 80 });
    const run = (soc: number) => strategy.evaluate(image({ soc }), [target], NOW);
    expect(run(79)).toEqual([]);
    expect(run(80)[0]?.reason.params).toEqual({ soc: 80, off: 75 });
    expect(run(79)).toHaveLength(1);
    expect(run(80)).toHaveLength(1);
    expect(run(75)).toHaveLength(1);
    expect(run(74)).toEqual([]);
  });

  it("onAboveSoc unter 5 %: Schwelle 0", () => {
    const strategy = new BatteryStrategy();
    const target = heater({ onAboveSoc: 3, offBelowSoc: 50 });
    expect(strategy.evaluate(image({ soc: 3 }), [target], NOW)[0]?.reason.params).toEqual({
      soc: 3,
      off: 0,
    });
    expect(strategy.evaluate(image({ soc: 0 }), [target], NOW)).toHaveLength(1);
  });

  it("ohne Ladestand gibt es keine Freigabe", () => {
    const strategy = new BatteryStrategy();
    expect(strategy.evaluate(image({ soc: 95 }), [heater()], NOW)).toHaveLength(1);
    const unknown = image();
    unknown.nodes[0].readings["battery@1/soc"] = { value: 95, quality: "stale", ts: 0 };
    expect(strategy.evaluate(unknown, [heater()], NOW)).toEqual([]);
    expect(strategy.evaluate(image({ soc: 70 }), [heater()], NOW)).toEqual([]);
  });

  it("mittelt den Ladestand über alle Speicher oder nimmt den gewählten", () => {
    const img = testStrategyImage({
      nodes: [
        { id: "a", type: "storage", readings: { "battery@1/soc": 40 } },
        { id: "b", type: "storage", readings: { "battery@1/soc": 80 } },
      ],
    });
    expect(socOf(img, null)).toBe(60);
    expect(socOf(img, "b")).toBe(80);
    expect(socOf(img, "x")).toBeNull();
  });
});

describe("strategy-battery: Ausblick", () => {
  const CHEAP: ImageSlot[] = [
    { start: NOW - HOUR, end: NOW, value: 5 },
    { start: NOW, end: NOW + HOUR, value: 8 },
    { start: NOW + HOUR, end: NOW + 2 * HOUR, value: 30 },
    { start: NOW + 2 * HOUR, end: NOW + 3 * HOUR, value: 9 },
  ];

  it("Speicher: Netzladen in den günstigen Slots unter dem Ziel, Kurzinfo Netzladen und Halten", () => {
    const strategy = new BatteryStrategy();
    const target = storage({ priceLimit: 10, holdWhile: ["wallbox"] });
    const outlook = strategy.outlook(target, image({ soc: 50, tariff: CHEAP }), NOW);
    const charge = { kind: "battery-mode", value: "charge" };
    expect(outlook).toEqual({
      slots: [
        { start: NOW, end: NOW + HOUR, ...charge },
        { start: NOW + 2 * HOUR, end: NOW + 3 * HOUR, ...charge },
      ],
      note: {
        key: "strategy-battery.outlook.chargeHold",
        params: { limit: 10, goal: 80, consumer: "wallbox" },
      },
    });
    expect(strategy.outlook(target, image({ soc: 85, tariff: CHEAP }), NOW).slots).toEqual([]);
    const charging = storage({ priceLimit: 15, targetSoc: 90 });
    expect(strategy.outlook(charging, image({ tariff: CHEAP }), NOW).note).toEqual({
      key: "strategy-battery.outlook.charge",
      params: { limit: 15, goal: 90 },
    });
    expect(strategy.outlook(storage({ holdWhile: ["wallbox"] }), image(), NOW).note).toEqual({
      key: "strategy-battery.outlook.hold",
      params: { consumer: "wallbox" },
    });
    expect(strategy.outlook(storage({}), image({ tariff: CHEAP }), NOW)).toEqual({
      slots: [],
      note: null,
    });
  });

  it("Verbraucher: nur die wirksamen Schwellen", () => {
    const strategy = new BatteryStrategy();
    expect(strategy.outlook(heater({ onAboveSoc: 70, offBelowSoc: 68 }), image(), NOW)).toEqual({
      slots: [],
      note: { key: "strategy-battery.outlook.soc", params: { on: 70, off: 65 } },
    });
  });
});
