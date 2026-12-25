import { testStrategyImage, type TestImageInput } from "@voltgate/sdk/testing";
import type { StrategyTargetInput } from "@voltgate/sdk/worker";
import { describe, expect, it } from "vitest";
import { SocSwitchStrategy, socOf } from "../src/soc-switch.js";

const NOW = Date.UTC(2026, 0, 10, 12);

function image({ soc = 50 }: { soc?: number } = {}) {
  const input: TestImageInput = {
    ts: NOW,
    nodes: [
      {
        id: "speicher",
        type: "storage",
        readings: { "battery@1/soc": soc, "battery.control@1/mode": "normal" },
      },
      { id: "heizstab" },
      { id: "zaehler" },
    ],
    consumers: [
      { id: "heizstab", kind: "switch", power: 0 },
      { id: "zaehler", kind: "meter", power: 0 },
    ],
  };
  return testStrategyImage(input);
}

const heater = (config: Record<string, unknown> = {}): StrategyTargetInput => ({
  node: "heizstab",
  type: "consumer",
  config: { onAboveSoc: 90, offBelowSoc: 60, ...config },
});

describe("strategy-battery: Schalten nach Ladestand", () => {
  it("schaltet ab onAboveSoc ein und hält bis unter offBelowSoc (Hysterese)", () => {
    const strategy = new SocSwitchStrategy();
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
    const strategy = new SocSwitchStrategy();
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
    const strategy = new SocSwitchStrategy();
    const target = heater({ onAboveSoc: 3, offBelowSoc: 50 });
    expect(strategy.evaluate(image({ soc: 3 }), [target], NOW)[0]?.reason.params).toEqual({
      soc: 3,
      off: 0,
    });
    expect(strategy.evaluate(image({ soc: 0 }), [target], NOW)).toHaveLength(1);
  });

  it("ohne Ladestand gibt es keine Freigabe", () => {
    const strategy = new SocSwitchStrategy();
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

  it("ohne Schalter (Art meter) und für Speicher-Ziele keine Vorgabe", () => {
    const strategy = new SocSwitchStrategy();
    const meter: StrategyTargetInput = { ...heater(), node: "zaehler" };
    const storage: StrategyTargetInput = { node: "speicher", type: "storage", config: {} };
    expect(strategy.evaluate(image({ soc: 95 }), [meter, storage], NOW)).toEqual([]);
  });

  it("Ausblick: nur die wirksamen Schwellen", () => {
    const strategy = new SocSwitchStrategy();
    expect(strategy.outlook(heater({ onAboveSoc: 70, offBelowSoc: 68 }))).toEqual({
      slots: [],
      note: { key: "strategy-battery.outlook.soc", params: { on: 70, off: 65 } },
    });
  });
});
