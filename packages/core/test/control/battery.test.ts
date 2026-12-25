import type { AppliedDirective, BatteryMode, Quality, SiteNode } from "@voltgate/sdk/schema";
import { describe, expect, it } from "vitest";
import {
  BATTERY_GRACE_MS,
  batteryDecisions,
  normalizeCandidates,
  trackDirectives,
  type BatteryInput,
} from "../../src/control/battery.js";
import {
  HOLD_AFTER_MS,
  holdsOf,
  trackHolds,
  type LastRunning,
} from "../../src/control/battery-hold.js";
import type { ProcessImage, Reading } from "../../src/control/process-image.js";

const NOW = 1_000_000;

const storage = (id: string): SiteNode => ({
  ...{ id, type: "storage", name: id, parent: "netz", settings: {} },
  ...{ device: `${id}-gerät`, capability: "battery@1" },
});

const NODES: SiteNode[] = [
  storage("speicher"),
  storage("zweiter"),
  { id: "wallbox", type: "consumer", name: "Wallbox", parent: "netz", settings: {} },
];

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
    ...{ holds: new Map(), dryRun: false },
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

describe("batteryDecisions mit Halten", () => {
  const running = { consumer: "wallbox", after: null };
  const holding = (extra: Partial<BatteryInput>) =>
    batteryDecisions(input({ holds: new Map([["speicher", running]]), ...extra }))[0];
  const holdWhile = { key: "core.reason.batteryHoldWhile", params: { consumer: "Wallbox" } };

  it("hält ohne Ziel, solange der Verbraucher läuft", () => {
    const normal = image({ speicher: ["normal", "good"] });
    expect(holding({ targeted: new Set(), image: normal })).toEqual({
      ...{ storage: "speicher", mode: "hold", changed: true },
      reason: holdWhile,
    });
  });

  it("nach dem Stopp 60 s Nachlauf, danach keine Entscheidung (Rückkehr über normalize)", () => {
    const storages = [{ id: "speicher", holdWhile: ["wallbox"] }];
    const last = new Map<string, LastRunning>();
    trackHolds(last, storages, new Set(["wallbox"]), NOW);
    const after = (ms: number) => {
      const holds = holdsOf(storages, last, new Set(), NOW + ms);
      const img = image({ speicher: ["hold", "good"] }, NOW + ms);
      return batteryDecisions(input({ targeted: new Set(), holds, image: img }));
    };
    expect(after(20_000)[0]).toEqual({
      ...{ storage: "speicher", mode: "hold", changed: false },
      reason: { key: "core.reason.batteryHoldAfter", params: { consumer: "Wallbox", seconds: 20 } },
    });
    expect(after(HOLD_AFTER_MS)).toEqual([]);
  });

  it("macht aus normal einer Strategie hold; charge und hold der Strategie bleiben", () => {
    const fromNormal = holding({ directives: [directive("normal")] });
    expect(fromNormal).toMatchObject({ mode: "hold", changed: true, reason: holdWhile });
    expect(holding({ directives: [directive("charge")] })).toMatchObject({
      ...{ mode: "charge", changed: false },
      reason: { key: "strategy-x.reason.go" },
    });
    const img = image({ speicher: ["normal", "good"] });
    expect(holding({ directives: [directive("hold")], image: img })).toMatchObject({
      ...{ mode: "hold", changed: true },
      reason: { key: "strategy-x.reason.go" },
    });
  });

  it("ein geführter Speicher ohne Vorgabe hält statt nach 60 s auf normal zu gehen", () => {
    const old = new Map([["speicher", NOW - BATTERY_GRACE_MS]]);
    const img = image({ speicher: ["normal", "good"] });
    expect(holding({ lastDirective: old, image: img })).toMatchObject({ mode: "hold" });
  });

  it("läuft der Verbraucher im Nachlauf wieder an, bleibt hold ohne Unterbrechung", () => {
    const storages = [{ id: "speicher", holdWhile: ["wallbox"] }];
    const last = new Map<string, LastRunning>();
    trackHolds(last, storages, new Set(["wallbox"]), NOW);
    trackHolds(last, storages, new Set(), NOW + 30_000);
    trackHolds(last, storages, new Set(["wallbox"]), NOW + 50_000);
    trackHolds(last, storages, new Set(), NOW + 60_000);
    const holds = holdsOf(storages, last, new Set(), NOW + 100_000);
    expect(holds.get("speicher")).toEqual({ consumer: "wallbox", after: 50 });
  });

  it("nutzt im Schattenbetrieb den virtuellen Modus", () => {
    const dryRun = { dryRun: true, targeted: new Set<string>() };
    const virtual = new Map([["speicher", "hold" as const]]);
    expect(holding({ ...dryRun, virtual })).toMatchObject({ mode: "hold", changed: false });
    expect(
      holding({ ...dryRun, virtual: new Map([["speicher", "normal" as const]]) }),
    ).toMatchObject({
      mode: "hold",
      changed: true,
    });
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
