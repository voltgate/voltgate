import type { ConsumerKind, Quality } from "@voltgate/sdk/schema";
import { describe, expect, it } from "vitest";
import { paramsOf, type ControlConsumer } from "../../src/control/consumers.js";
import { isRunning, RUNNING_POWER_W } from "../../src/control/consumer-running.js";
import type { ProcessImage, Reading } from "../../src/control/process-image.js";

const NOW = 1_000_000;

function consumer(kind: ConsumerKind): ControlConsumer {
  const capability = { switch: "switch@1", charger: "charger@1", meter: "meter.power@1" }[kind];
  const node = { id: "gerät", type: "consumer", name: "Gerät", parent: "netz", settings: {} };
  return {
    ...{ node: { ...node, device: "dev", capability } as ControlConsumer["node"], kind },
    ...{ mode: "smart", baseMode: "smart", manual: null, params: paramsOf({}), priority: 1 },
  };
}

function image(readings: Record<string, [unknown, Quality]>): ProcessImage {
  const map = new Map<string, Reading>();
  for (const [key, [value, quality]] of Object.entries(readings))
    map.set(key, { value, quality, ts: NOW });
  return { ts: NOW, nodes: new Map([["gerät", map]]) };
}

describe("isRunning", () => {
  it("Wallbox: nur Status charging mit good", () => {
    const box = consumer("charger");
    const status = (value: string, quality: Quality = "good") =>
      image({ "charger@1/status": [value, quality], "charger@1/enabled": [true, "good"] });
    expect(isRunning(box, status("charging"), true)).toBe(true);
    expect(isRunning(box, status("connected"), true)).toBe(false);
    expect(isRunning(box, status("charging", "stale"), true)).toBe(false);
  });

  it("Wallbox ohne Erlaubnis (Art meter) läuft ebenso über den Status", () => {
    expect(
      isRunning(consumer("meter"), image({ "charger@1/status": ["charging", "good"] }), null),
    ).toBe(true);
  });

  it("Leistung über 100 W mit good", () => {
    const plug = consumer("switch");
    const power = (value: number, quality: Quality = "good") =>
      image({ "meter.power@1/power": [value, quality], "switch@1/on": [true, "good"] });
    expect(isRunning(plug, power(RUNNING_POWER_W + 1), false)).toBe(true);
    expect(isRunning(plug, power(RUNNING_POWER_W), true)).toBe(false);
    expect(isRunning(plug, power(2000, "stale"), true)).toBe(false);
    expect(
      isRunning(consumer("meter"), image({ "meter.power@1/power": [800, "good"] }), null),
    ).toBe(true);
  });

  it("ohne Messwert gilt der Schaltzustand der Regelung", () => {
    const plug = consumer("switch");
    const reachable = image({ "switch@1/on": [true, "good"] });
    expect(isRunning(plug, reachable, true)).toBe(true);
    expect(isRunning(plug, reachable, false)).toBe(false);
    expect(isRunning(consumer("meter"), image({}), null)).toBe(false);
  });

  it("nicht erreichbar läuft nicht", () => {
    expect(isRunning(consumer("switch"), image({ "switch@1/on": [true, "stale"] }), true)).toBe(
      false,
    );
    expect(isRunning(consumer("switch"), image({}), true)).toBe(false);
  });
});
