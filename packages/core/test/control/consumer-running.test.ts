import type { ConsumerKind, Quality } from "@voltgate/sdk/schema";
import { describe, expect, it } from "vitest";
import { paramsOf, type ControlConsumer } from "../../src/control/consumers.js";
import { HOLD_MAX_MS, RUNNING_POWER_W, runState } from "../../src/control/consumer-running.js";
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

/** Läuft? Mit Schaltzustand der Regelung, eingeschaltet vor `ms` */
const stateOf = (on: boolean | null, ms = 0) =>
  on === null ? undefined : { on, since: on ? NOW - ms : null };
const isRunning = (each: ControlConsumer, img: ProcessImage, on: boolean | null) =>
  runState(each, img, stateOf(on), NOW) === "running";

describe("runState", () => {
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

  it("ohne Messwert abgelaufen ab 12 h nach dem Einschalten; ohne since läuft es", () => {
    const plug = consumer("switch");
    const reachable = image({ "switch@1/on": [true, "good"] });
    expect(runState(plug, reachable, stateOf(true, HOLD_MAX_MS - 1), NOW)).toBe("running");
    expect(runState(plug, reachable, stateOf(true, HOLD_MAX_MS), NOW)).toBe("expired");
    expect(runState(plug, reachable, { on: true, since: null }, NOW)).toBe("running");
    expect(runState(plug, reachable, undefined, NOW)).toBe("stopped");
  });

  it("mit Messwert oder Ladestatus nie abgelaufen", () => {
    const old = stateOf(true, 2 * HOLD_MAX_MS);
    const power = (value: number) =>
      image({ "meter.power@1/power": [value, "good"], "switch@1/on": [true, "good"] });
    expect(runState(consumer("switch"), power(800), old, NOW)).toBe("running");
    expect(runState(consumer("switch"), power(0), old, NOW)).toBe("stopped");
    const charging = image({ "charger@1/status": ["charging", "good"] });
    expect(runState(consumer("charger"), charging, old, NOW)).toBe("running");
  });
});
