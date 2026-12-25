import { createTestAddonContext, testStrategyImage } from "@voltgate/sdk/testing";
import { describe, expect, it } from "vitest";
import { ChargePowerStore, LEARNED_SAMPLES } from "../src/charge-power.js";

interface Scene {
  mode?: string;
  soc?: number;
  power?: number;
  pv?: number;
}

function image({ mode = "charge", soc = 50, power = -4000, pv = 0 }: Scene = {}) {
  return testStrategyImage({
    nodes: [
      {
        id: "speicher",
        type: "storage",
        readings: {
          "battery@1/soc": soc,
          "battery@1/power": power,
          "battery.control@1/mode": mode,
        },
      },
      { id: "pv", type: "producer", readings: { "meter.power@1/power": pv } },
    ],
  });
}

function setup() {
  const ctx = createTestAddonContext();
  const store = new ChargePowerStore();
  const observe = (scene: Scene = {}, times = 1) => {
    for (let i = 0; i < times; i++) store.observe(image(scene), "speicher", ctx.logger);
  };
  return { ctx, store, observe };
}

describe("ChargePowerStore", () => {
  it("lernt nur bei charge, unter 90 %, PV unter 100 W und über 100 W Ladeleistung", () => {
    const { store, observe } = setup();
    observe({ mode: "normal" }, 30);
    observe({ soc: 90 }, 30);
    observe({ pv: 100 }, 30);
    observe({ power: -100 }, 30);
    expect(store.learned("speicher")).toBeNull();
    observe({}, LEARNED_SAMPLES - 1);
    expect(store.learned("speicher")).toBeNull();
    expect(store.powerOf("speicher", 3000)).toBe(3000);
    observe();
    expect(store.learned("speicher")).toBe(4000);
    expect(store.powerOf("speicher", 3000)).toBe(4000);
  });

  it("PV-Knoten ohne guten Wert: keine Probe", () => {
    const { ctx, store } = setup();
    const img = image();
    img.nodes[1].readings["meter.power@1/power"] = { value: 0, quality: "stale", ts: 0 };
    for (let i = 0; i < 30; i++) store.observe(img, "speicher", ctx.logger);
    expect(store.learned("speicher")).toBeNull();
  });

  it("gleitender Mittelwert; Logzeile beim ersten Wert und bei mehr als 10 % Abweichung", () => {
    const { ctx, store, observe } = setup();
    observe({}, LEARNED_SAMPLES);
    expect(ctx.lines.filter((l) => l.includes("charge power learned"))).toHaveLength(1);
    expect(ctx.lines.join("\n")).toMatch(/msg="charge power learned" storage=speicher watts=4000/);
    observe({ power: -4300 });
    expect(store.learned("speicher")).toBeCloseTo(4030, 6);
    expect(ctx.lines.filter((l) => l.includes("charge power learned"))).toHaveLength(1);
    observe({ power: -5000 }, 10);
    expect(ctx.lines.filter((l) => l.includes("charge power learned"))).toHaveLength(2);
  });

  it("speichert höchstens alle 5 min und bei flush; load liest den Stand", async () => {
    const { ctx, store, observe } = setup();
    await store.load(ctx.kv);
    observe({}, LEARNED_SAMPLES);
    await store.save(0);
    expect(ctx.kvData.get("chargePower")).toEqual({ speicher: { watts: 4000, samples: 20 } });
    observe({ power: -5000 });
    await store.save(4 * 60_000);
    expect(ctx.kvData.get("chargePower")).toMatchObject({ speicher: { samples: 20 } });
    await store.save(5 * 60_000);
    expect(ctx.kvData.get("chargePower")).toMatchObject({ speicher: { samples: 21 } });
    observe();
    await store.flush();
    expect(ctx.kvData.get("chargePower")).toMatchObject({ speicher: { samples: 22 } });
    const restored = new ChargePowerStore();
    await restored.load(ctx.kv);
    expect(restored.learned("speicher")).toBe(store.learned("speicher"));
  });
});
