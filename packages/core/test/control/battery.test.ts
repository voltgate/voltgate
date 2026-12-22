import type { AppliedDirective, BatteryMode, Quality, SiteNode } from "@voltgate/sdk/schema";
import { describe, expect, it } from "vitest";
import {
  BATTERY_GRACE_MS,
  batteryDecisions,
  normalizeCandidates,
  trackDirectives,
  type BatteryInput,
} from "../../src/control/battery.js";
import type { ProcessImage, Reading } from "../../src/control/process-image.js";

const NOW = 1_000_000;

const storage = (id: string): SiteNode => ({
  ...{ id, type: "storage", name: id, parent: "netz", settings: {} },
  ...{ device: `${id}-gerät`, capability: "battery@1" },
});

const NODES = [storage("speicher"), storage("zweiter")];

/** Gemeldeter Modus je Speicher; `null` = ohne `battery.control@1` */
function image(modes: Record<string, [unknown, Quality] | null>, ts = NOW): ProcessImage {
  const nodes = new Map<string, Map<string, Reading>>();
  for (const [id, mode] of Object.entries(modes)) {
    const readings = new Map<string, Reading>();
    if (mode) readings.set("battery.control@1/mode", { value: mode[0], quality: mode[1], ts });
    nodes.set(id, readings);
  }
  return { ts, nodes };
}

const directive = (value: BatteryMode): AppliedDirective => ({
  ...{ target: "speicher", kind: "battery-mode", value, until: NOW + 60_000 },
  ...{ reason: { key: "strategy-x.reason.go" }, addon: "strategy-x", strategy: "x" },
  name: "strategy-x.name",
});

function input(extra: Partial<BatteryInput>): BatteryInput {
  return {
    ...{ nodes: NODES, image: image({ speicher: ["charge", "good"] }), directives: [] },
    ...{ targeted: new Set(["speicher"]), virtual: new Map(), lastDirective: new Map() },
    dryRun: false,
    ...extra,
  };
}

describe("batteryDecisions", () => {
  it("folgt der Vorgabe", () => {
    expect(batteryDecisions(input({ directives: [directive("hold")] }))).toEqual([
      expect.objectContaining({ storage: "speicher", mode: "hold", changed: true }),
    ]);
  });

  it("hält den Modus ohne Vorgabe bis 59 s, ab 60 s gilt normal", () => {
    const held = (ms: number) =>
      batteryDecisions(input({ lastDirective: new Map([["speicher", NOW - ms]]) }))[0];
    expect(held(59_000)).toEqual({
      ...{ storage: "speicher", mode: "charge", changed: false },
      reason: { key: "core.reason.batteryDirectiveMissing", params: { seconds: 59 } },
    });
    expect(held(BATTERY_GRACE_MS)).toEqual({
      ...{ storage: "speicher", mode: "normal", changed: true },
      reason: { key: "core.reason.batteryNormal" },
    });
  });

  it("ohne Vorgabe und im Modus normal gibt es keine Haltezeit", () => {
    const normal = input({ image: image({ speicher: ["normal", "good"] }) });
    expect(batteryDecisions(normal)[0]).toMatchObject({ mode: "normal", changed: false });
  });

  it("nutzt im dry-run den virtuellen Modus", () => {
    const dryRun = input({ dryRun: true, virtual: new Map([["speicher", "hold" as const]]) });
    expect(batteryDecisions({ ...dryRun, directives: [directive("hold")] })[0]).toMatchObject({
      mode: "hold",
      changed: false,
    });
  });

  it("ohne gemeldeten Modus gibt es keine Entscheidung", () => {
    expect(batteryDecisions(input({ image: image({ speicher: null }) }))).toEqual([]);
  });

  it("entscheidet nur für geführte Speicher", () => {
    expect(batteryDecisions(input({ targeted: new Set() }))).toEqual([]);
  });
});

describe("trackDirectives", () => {
  it("beginnt die Haltezeit beim ersten Zyklus und erneuert sie mit jeder Vorgabe", () => {
    const last = new Map<string, number>([["weg", 1]]);
    trackDirectives(last, new Set(["speicher"]), [], NOW);
    expect(last).toEqual(new Map([["speicher", NOW]]));
    trackDirectives(last, new Set(["speicher"]), [], NOW + 10_000);
    expect(last.get("speicher")).toBe(NOW);
    trackDirectives(last, new Set(["speicher"]), [directive("hold")], NOW + 20_000);
    expect(last.get("speicher")).toBe(NOW + 20_000);
  });
});

describe("normalizeCandidates", () => {
  it("liefert Speicher mit Modus ≠ normal und Qualität good", () => {
    const img = image({ speicher: ["charge", "good"], zweiter: ["hold", "stale"] });
    expect(normalizeCandidates(NODES, img).map((n) => n.id)).toEqual(["speicher"]);
    const both = image({ speicher: ["hold", "good"], zweiter: ["charge", "good"] });
    expect(normalizeCandidates(NODES, both, new Set(["zweiter"])).map((n) => n.id)).toEqual([
      "zweiter",
    ]);
    expect(normalizeCandidates(NODES, image({ speicher: ["normal", "good"] }))).toEqual([]);
    expect(normalizeCandidates(NODES, image({ speicher: ["hold", "error"] }))).toEqual([]);
  });
});
