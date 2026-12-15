import type { SiteNode } from "@voltgate/sdk/schema";
import { describe, expect, it } from "vitest";
import type { ControlConsumer } from "../../src/control/consumers.js";
import { paramsOf } from "../../src/control/consumers.js";
import { handleManual, nextExpiry } from "../../src/control/manual-override.js";
import type { ProcessImage, Reading } from "../../src/control/process-image.js";
import { commandsFor } from "../../src/control/write.js";

const node: SiteNode = {
  id: "wallbox",
  type: "consumer",
  name: "Wallbox",
  parent: "netz",
  device: "wb",
  capability: "charger@1",
  settings: {},
};

const consumer: ControlConsumer = {
  node,
  kind: "charger",
  mode: "smart",
  baseMode: "smart",
  manual: null,
  params: paramsOf({}, "charger"),
  priority: 1,
};

function image(values: Record<string, unknown>): ProcessImage {
  const readings = new Map<string, Reading>(
    Object.entries(values).map(([key, value]) => [key, { value, quality: "good", ts: 0 }]),
  );
  return { ts: 0, nodes: new Map([["wallbox", readings]]) };
}

describe("commandsFor (Wallbox)", () => {
  it("pausiert vor dem Phasenwechsel und gibt danach wieder frei", () => {
    const charging = image({
      "charger@1/enabled": true,
      "charger@1/current": 6,
      "charger.phases@1/phases": 3,
    });
    const decision = {
      ...{ consumer: "wallbox", action: "on" as const, value: 13, phases: 1 as const },
      ...{ changed: true, reason: { key: "core.reason.phaseSwitch" } },
    };
    expect(commandsFor(decision, consumer, charging).map((c) => [c.name, c.args])).toEqual([
      ["enable", { enabled: false }],
      ["setPhases", { phases: 1 }],
      ["setCurrent", { current: 13 }],
      ["enable", { enabled: true }],
    ]);
  });

  it("schaltet bei gesperrter Wallbox nur die Phasen um", () => {
    const idle = image({ "charger@1/enabled": false, "charger.phases@1/phases": 3 });
    const decision = {
      ...{ consumer: "wallbox", action: "off" as const, phases: 1 as const },
      ...{ changed: true, reason: { key: "core.reason.phaseSwitch" } },
    };
    expect(commandsFor(decision, consumer, idle).map((c) => c.name)).toEqual(["setPhases"]);
  });
});

describe("Handschaltung", () => {
  it("expire endet um expireAt (Ortszeit) bzw. beim Gegenzustand", () => {
    const now = new Date(2026, 5, 21, 22, 30).getTime();
    expect(nextExpiry(now, "00:00")).toBe(new Date(2026, 5, 22, 0, 0).getTime());
    expect(nextExpiry(now, "23:00")).toBe(new Date(2026, 5, 21, 23, 0).getTime());
    const input = { policy: "expire" as const, on: true, now, expireAt: "00:00" };
    const set = handleManual({ ...input, current: null });
    expect(set).toMatchObject({ kind: "set", override: { mode: "on" } });
    const current = { mode: "on" as const, since: now, until: null };
    expect(handleManual({ ...input, on: false, current })).toEqual({ kind: "clear" });
  });

  it("Wallboxen behalten die Handschaltung, andere bis expireAt", () => {
    expect(paramsOf({}, "charger").onManual).toBe("keep");
    expect(paramsOf({}, "switch").onManual).toBe("expire");
  });
});
