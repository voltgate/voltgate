import type { AppliedDirective, BatteryMode, Quality, SiteNode } from "@voltgate/sdk/schema";
import { describe, expect, it } from "vitest";
import {
  BATTERY_GRACE_MS,
  BATTERY_SWITCH_INTERVAL_MS,
  batteryDecisions,
  modeLocked,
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
import type { Refill } from "../../src/control/battery-reserve.js";
import type { ProcessImage, Reading } from "../../src/control/process-image.js";

const NOW = 1_000_000;
const RUNNING = new Map([["wallbox", "running" as const]]);
const STOPPED = new Map([["wallbox", "stopped" as const]]);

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
    ...{ holds: new Map(), refills: new Map(), refillCharge: new Set() },
    ...{ chargeBlocks: new Map() },
    ...{ lastChange: new Map(), dryRun: false },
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
  const running = { consumer: "wallbox", after: null, expired: false };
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
    trackHolds(last, storages, RUNNING, NOW);
    const after = (ms: number) => {
      const holds = holdsOf(storages, last, STOPPED, NOW + ms);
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
    trackHolds(last, storages, RUNNING, NOW);
    trackHolds(last, storages, STOPPED, NOW + 30_000);
    trackHolds(last, storages, RUNNING, NOW + 50_000);
    trackHolds(last, storages, STOPPED, NOW + 60_000);
    const holds = holdsOf(storages, last, STOPPED, NOW + 100_000);
    expect(holds.get("speicher")).toEqual({
      consumer: "wallbox",
      after: 50,
      expired: false,
    });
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

describe("Halten abgelaufen", () => {
  const expired = { consumer: "wallbox", after: null, expired: true };
  const ended = (extra: Partial<BatteryInput>) =>
    batteryDecisions(input({ holds: new Map([["speicher", expired]]), ...extra }))[0];

  it("lässt normal stehen und nennt den Verbraucher", () => {
    const img = image({ speicher: ["hold", "good"] });
    expect(ended({ targeted: new Set(), image: img })).toEqual({
      ...{ storage: "speicher", mode: "normal", changed: true },
      reason: { key: "core.reason.batteryHoldExpired", params: { consumer: "Wallbox", hours: 12 } },
    });
  });

  it("eine Vorgabe der Strategie behält ihren Grund", () => {
    for (const mode of ["normal", "hold", "charge"] as const)
      expect(ended({ directives: [directive(mode)] })).toMatchObject({
        mode,
        reason: { key: "strategy-x.reason.go" },
      });
  });
});

describe("batteryDecisions mit Nachladen der Reserve", () => {
  const NORMAL = image({ speicher: ["normal", "good"] });
  const refill = { key: "core.reason.batteryReserveRefill", params: { soc: 7, reserve: 10 } };
  const hold = (expired: boolean) =>
    new Map([["speicher", { consumer: "wallbox", after: null, expired }]]);
  const refilling = (extra: Partial<BatteryInput>) =>
    batteryDecisions(
      input({ refills: new Map([["speicher", { soc: 7.9, reserve: 10 }]]), ...extra }),
    )[0];

  it("lädt ohne Strategie und bei der Vorgabe normal nach, Ladestand abgerundet", () => {
    const expected = { storage: "speicher", mode: "charge", changed: true, reason: refill };
    expect(refilling({ targeted: new Set(), image: NORMAL })).toEqual(expected);
    expect(refilling({ directives: [directive("normal")], image: NORMAL })).toEqual(expected);
  });

  it("charge und hold einer Strategie bleiben mit ihrem Grund", () => {
    for (const mode of ["charge", "hold"] as const)
      expect(refilling({ directives: [directive(mode)], image: NORMAL })).toMatchObject({
        ...{ mode, reason: { key: "strategy-x.reason.go" } },
      });
  });

  it("laufendes Halten geht vor, abgelaufenes nicht", () => {
    const untargeted = { targeted: new Set<string>(), image: NORMAL };
    expect(refilling({ ...untargeted, holds: hold(false) })).toMatchObject({
      ...{ mode: "hold", reason: { key: "core.reason.batteryHoldWhile" } },
    });
    expect(refilling({ ...untargeted, holds: hold(true) })).toMatchObject({
      ...{ mode: "charge", reason: refill },
    });
  });

  it("der Beginn wartet den Mindestabstand ab, das Ende nicht", () => {
    const lastChange = new Map([["speicher", { mode: "normal" as const, at: NOW - 10_000 }]]);
    expect(refilling({ image: NORMAL, lastChange })).toMatchObject({
      ...{ mode: "normal", changed: false },
      reason: { key: "core.reason.batteryModeHeld", params: { seconds: 50 } },
    });
    const charged = new Map([["speicher", { mode: "charge" as const, at: NOW - 1000 }]]);
    const refillCharge = new Set(["speicher"]);
    expect(refilling({ refills: new Map(), refillCharge, lastChange: charged })).toMatchObject({
      ...{ mode: "normal", changed: true },
    });
  });

  it("charge aus dem Nachladen kennt ohne Vorgabe keine Haltezeit", () => {
    const own = {
      refillCharge: new Set(["speicher"]),
      lastDirective: new Map([["speicher", NOW - 10_000]]),
    };
    expect(refilling(own)).toMatchObject({ mode: "charge", changed: false, reason: refill });
    expect(refilling({ ...own, holds: hold(false) })).toMatchObject({
      ...{ mode: "hold", changed: true },
    });
    expect(refilling({ ...own, refills: new Map() })).toMatchObject({
      ...{ mode: "normal", changed: true, reason: { key: "core.reason.batteryNormal" } },
    });
  });

  it("zwei Speicher laden unabhängig nach", () => {
    const both = image({ speicher: ["normal", "good"], zweiter: ["normal", "good"] });
    const decided = (refills: BatteryInput["refills"]) =>
      batteryDecisions(input({ targeted: new Set(), image: both, refills })).map(
        ({ storage: id, mode, reason }) => [id, mode, reason.params],
      );
    const first: [string, Refill] = ["speicher", { soc: 5, reserve: 10 }];
    const second: [string, Refill] = ["zweiter", { soc: 12, reserve: 20 }];
    expect(decided(new Map([second]))).toEqual([["zweiter", "charge", second[1]]]);
    expect(decided(new Map([first, second]))).toEqual([
      ["speicher", "charge", first[1]],
      ["zweiter", "charge", second[1]],
    ]);
  });
});

describe("Mindestabstand des Speichermodus", () => {
  const changedAgo = (mode: BatteryMode, ms: number) => ({
    lastChange: new Map([["speicher", { mode, at: NOW - ms }]]),
  });

  it("hält den aktuellen Modus mit Restzeit und wechselt nach 60 s", () => {
    const img = image({ speicher: ["hold", "good"] });
    const wish = { image: img, directives: [directive("normal")] };
    expect(batteryDecisions(input({ ...wish, ...changedAgo("hold", 12_500) }))[0]).toEqual({
      ...{ storage: "speicher", mode: "hold", changed: false },
      reason: { key: "core.reason.batteryModeHeld", params: { seconds: 48 } },
    });
    const due = changedAgo("hold", BATTERY_SWITCH_INTERVAL_MS);
    expect(batteryDecisions(input({ ...wish, ...due }))[0]).toMatchObject({
      ...{ mode: "normal", changed: true },
    });
  });

  it("sperrt eine Wiederholung des zuletzt gesendeten Modus nicht", () => {
    const img = image({ speicher: ["normal", "good"] });
    const wish = { image: img, directives: [directive("hold")], ...changedAgo("hold", 10_000) };
    expect(batteryDecisions(input(wish))[0]).toMatchObject({ mode: "hold", changed: true });
  });

  it("gemeldetes charge endet sofort, auch 5 s nach einem eigenen normal", () => {
    for (const mode of ["hold", "normal"] as const) {
      const wish = { directives: [directive(mode)], ...changedAgo("normal", 5000) };
      expect(batteryDecisions(input(wish))[0]).toMatchObject({ mode, changed: true });
    }
  });

  it("vergleicht im Schattenbetrieb mit dem virtuellen Modus", () => {
    const dryRun = { dryRun: true, virtual: new Map([["speicher", "hold" as const]]) };
    const wish = { ...dryRun, directives: [directive("normal")], ...changedAgo("hold", 10_000) };
    expect(batteryDecisions(input(wish))[0]).toMatchObject({ mode: "hold", changed: false });
  });

  it("ohne früheren Wechsel nie gesperrt", () => {
    expect(modeLocked("normal", "hold", undefined, NOW)).toBe(false);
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

  it("lässt Speicher im Mindestabstand aus", () => {
    const img = image({ speicher: ["hold", "good"], zweiter: ["hold", "good"] });
    const locked = (id: string, mode: unknown) => id === "speicher" && mode === "hold";
    expect(normalizeCandidates(NODES, img, undefined, locked).map((n) => n.id)).toEqual([
      "zweiter",
    ]);
  });
});

describe("batteryDecisions mit Grenze beim Netzladen", () => {
  const block = {
    key: "core.reason.batteryChargeLimited",
    params: { circuit: "Netz", seconds: 200 },
  };
  const running = { consumer: "wallbox", after: null, expired: false };
  const blocked = (extra: Partial<BatteryInput>) =>
    batteryDecisions(input({ chargeBlocks: new Map([["speicher", block]]), ...extra }))[0];
  const stopped = { storage: "speicher", mode: "normal", changed: true, reason: block };

  it("aus der Vorgabe charge wird sofort normal mit diesem Grund", () => {
    const lastChange = new Map([["speicher", { mode: "charge" as const, at: NOW - 1000 }]]);
    expect(blocked({ directives: [directive("charge")], lastChange })).toEqual(stopped);
  });

  it("gilt auch in der Haltezeit ohne Vorgabe und beim Nachladen der Reserve", () => {
    expect(blocked({ lastDirective: new Map([["speicher", NOW - 10_000]]) })).toEqual(stopped);
    const refills = new Map<string, Refill>([["speicher", { soc: 5, reserve: 10 }]]);
    expect(blocked({ targeted: new Set(), refills })).toEqual(stopped);
  });

  it("läuft ein Verbraucher der Liste, hält der Speicher; abgelaufenes Halten verdeckt den Grund nicht", () => {
    const directives = [directive("charge")];
    expect(blocked({ directives, holds: new Map([["speicher", running]]) })).toMatchObject({
      ...{ mode: "hold", reason: { key: "core.reason.batteryHoldWhile" } },
    });
    const holds = new Map([["speicher", { ...running, expired: true }]]);
    const lastDirective = new Map([["speicher", NOW - 10_000]]);
    expect(blocked({ holds, lastDirective })).toEqual(stopped);
  });

  it("Vorgaben hold und normal bleiben", () => {
    const own = { key: "strategy-x.reason.go" };
    for (const mode of ["hold", "normal"] as const)
      expect(blocked({ directives: [directive(mode)] })).toMatchObject({ mode, reason: own });
  });
});
