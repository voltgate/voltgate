import { describe, expect, it } from "vitest";
import type { AllocConsumer, AllocResult, ConsumerParams } from "../../src/control/allocator.js";
import type { Reading } from "../../src/control/process-image.js";
import {
  applySafety,
  GRID_MAX_AGE_MS,
  GridWatch,
  type GridHealth,
  type SafetyInput,
} from "../../src/control/safety.js";

const PARAMS: ConsumerParams = {
  ...{ nominalPower: 1000, sunShare: 100, gridTolerance: 0, onDelay: 0, offDelay: 0 },
  ...{ minRuntime: 0, minOffTime: 0, minPower: null, maxPower: null, safeState: "off" },
  ...{ onManual: "expire", expireAt: "00:00", phaseSwitch: "auto", phaseSwitchDelay: 300 },
};

const TIMERS = {
  ...{ since: null, lastOff: null, pendingOnSince: null, pendingOffSince: null },
  ...{
    phasePendingSince: null,
    lastPhaseSwitch: null,
    currentRaisedAt: null,
    currentLoweredAt: null,
    phaseBlockedUntil: null,
    limitOffAt: null,
  },
};

function consumer(id: string, overrides: Partial<AllocConsumer> = {}): AllocConsumer {
  return {
    ...{ id, kind: "switch", mode: "smart", params: PARAMS, on: false, load: null },
    ...{ learnedPower: null, reachable: true, path: [], timers: TIMERS },
    ...overrides,
  };
}

const safeState = (state: ConsumerParams["safeState"]) => ({
  params: { ...PARAMS, safeState: state },
});

const RESULT: AllocResult = {
  ...{ available: 1200, decisions: [], timers: new Map(), violations: [], limiting: ["kreis"] },
  headrooms: new Map(),
};

function input(overrides: Partial<SafetyInput> = {}): SafetyInput {
  return {
    result: RESULT,
    consumers: [],
    grid: { good: true, age: 0 },
    gridName: "Netzzähler",
    holdAfterStaleMs: 60_000,
    started: true,
    headrooms: new Map(),
    now: 0,
    ...overrides,
  };
}

const stale = (ageMs: number): GridHealth => ({ good: false, age: ageMs });
const reading = (quality: Reading["quality"], ts: number): Reading => ({ value: 500, quality, ts });

describe("GridWatch", () => {
  it("ein guter Wert gilt bis zum Höchstalter von 30 s", () => {
    const watch = new GridWatch();
    expect(watch.update(reading("good", 0), GRID_MAX_AGE_MS)).toEqual({
      good: true,
      age: 30_000,
    });
  });

  it("ein guter, aber 31 s alter Wert gilt als veraltet; das Alter zählt ab seinem Zeitstempel", () => {
    const watch = new GridWatch();
    expect(watch.update(reading("good", 0), 0).good).toBe(true);
    expect(watch.update(reading("good", 0), 31_000)).toEqual({ good: false, age: 31_000 });
  });

  it("ein veralteter Wert zählt nicht als letzter guter Wert", () => {
    const watch = new GridWatch();
    expect(watch.update(reading("good", 0), 50_000)).toEqual({ good: false, age: 0 });
    expect(watch.update(reading("good", 0), 80_000)).toEqual({ good: false, age: 30_000 });
  });

  it("Qualität `error` ist kein guter Wert", () => {
    const watch = new GridWatch();
    watch.update(reading("good", 10_000), 10_000);
    expect(watch.update(reading("error", 20_000), 20_000)).toEqual({ good: false, age: 10_000 });
  });
});

describe("applySafety", () => {
  it("guter Netzwert nach der Startphase: die Verteilung gilt", () => {
    const result = applySafety(input());
    expect(result).toMatchObject({ active: true, safe: false, normalizeAll: false, pause: null });
    expect(result.limiting).toEqual(["kreis"]);
  });

  it("vor dem Ende der Startphase wird nichts geschaltet", () => {
    const result = applySafety(input({ started: false, consumers: [consumer("a", { on: true })] }));
    expect(result).toMatchObject({ active: false, safe: false, pause: null });
    expect(result.decisions[0]).toMatchObject({ action: "on", changed: false });
    expect(result.decisions[0]?.reason.key).toBe("core.reason.startup");
  });

  it("ohne Netzanschluss im Baum: halten, Speicher auf normal", () => {
    const result = applySafety(input({ gridName: null, consumers: [consumer("a")] }));
    expect(result).toMatchObject({ active: false, safe: false, normalizeAll: true });
    expect(result.pause?.key).toBe("core.reason.noGrid");
    expect(result.decisions[0]?.changed).toBe(false);
  });

  it("`holdAfterStale`: bis 60 s halten, ab 61 s der sichere Zustand", () => {
    const consumers = [consumer("a", { on: true })];
    const held = applySafety(input({ result: null, grid: stale(60_000), consumers }));
    expect(held).toMatchObject({ active: false, safe: false, normalizeAll: false });
    expect(held.pause).toEqual({
      key: "core.reason.gridStale",
      params: { device: "Netzzähler", age: 60 },
    });
    expect(held.decisions[0]).toMatchObject({ action: "on", changed: false });
    const safe = applySafety(input({ result: null, grid: stale(61_000), consumers }));
    expect(safe).toMatchObject({ active: false, safe: true, normalizeAll: true });
    expect(safe.decisions[0]).toMatchObject({ action: "off", changed: true });
  });

  it("sicherer Zustand: `off`, `on` und `hold`", () => {
    const consumers = [
      consumer("aus", { on: true, ...safeState("off") }),
      consumer("an", { on: false, ...safeState("on") }),
      consumer("halten", { on: true, ...safeState("hold") }),
    ];
    const result = applySafety(input({ result: null, grid: stale(120_000), consumers }));
    expect(result.decisions.map((d) => [d.consumer, d.action, d.changed])).toEqual([
      ["aus", "off", true],
      ["an", "on", true],
      ["halten", "on", false],
    ]);
    expect(result.decisions[0]?.reason).toEqual({
      key: "core.reason.safeState",
      params: { age: 120 },
    });
  });

  it("sicherer Zustand `on` schaltet hinter einem Kreis ohne Messung nicht ein", () => {
    const consumers = [
      consumer("bad", { on: false, path: ["bad"], ...safeState("on") }),
      consumer("laeuft", { on: true, load: 1000, path: ["bad"], ...safeState("on") }),
    ];
    const headrooms = new Map([["bad", { name: "Bad", w: 5000, a: 16, unmeasured: true }]]);
    const result = applySafety(input({ result: null, grid: stale(120_000), consumers, headrooms }));
    expect(result.decisions[0]).toMatchObject({ action: "off", changed: false });
    expect(result.decisions[0]?.reason).toEqual({
      key: "core.reason.circuitUnmeasured",
      params: { circuit: "Bad" },
    });
    expect(result.decisions[1]).toMatchObject({ action: "on", changed: false });
  });

  it("über der Grenze im sicheren Zustand: Zeiten und Verletzungen kommen mit", () => {
    const consumers = [consumer("ofen", { mode: "on", on: true, load: 3000, path: ["keller"] })];
    const headrooms = new Map([["keller", { name: "Keller", w: 2000, a: Infinity }]]);
    const result = applySafety(
      input({ result: null, grid: stale(120_000), consumers, headrooms, now: 500_000 }),
    );
    expect(result).toMatchObject({ safe: true, active: false, limiting: [] });
    expect(result.decisions[0]).toMatchObject({ action: "off", changed: true });
    expect(result.timers.get("ofen")?.limitOffAt).toBe(500_000);
    expect(result.violations).toEqual([{ consumer: "ofen", node: "keller", mode: "on" }]);
  });

  it("im sicheren Zustand bleiben Modus „An“ und nicht erreichbare Verbraucher", () => {
    const consumers = [
      consumer("modus", { mode: "on", on: true }),
      consumer("weg", { on: true, reachable: false }),
      consumer("anders", { on: false, reachable: false, identityMismatch: true }),
    ];
    const result = applySafety(input({ result: null, grid: stale(120_000), consumers }));
    expect(result.decisions.map((d) => [d.action, d.changed, d.reason.key])).toEqual([
      ["on", false, "core.reason.modeOn"],
      ["on", false, "core.reason.unreachable"],
      ["off", false, "core.reason.identityMismatch"],
    ]);
  });
});
