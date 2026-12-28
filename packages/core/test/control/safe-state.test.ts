// Sicherer Zustand je Verbraucher (→ ADR-015): Grenzen der Stromkreise gelten auch ohne Netzwert
import type { ConsumerMode, SafeState } from "@voltgate/sdk/schema";
import { describe, expect, it } from "vitest";
import {
  LIMIT_OFF_MS,
  type AllocConsumer,
  type ChargerInput,
  type ConsumerParams,
} from "../../src/control/allocator.js";
import type { Headroom, Headrooms } from "../../src/control/circuits.js";
import { safeDecisions } from "../../src/control/safe-state.js";

const NOW = 10_000_000;

const PARAMS: ConsumerParams = {
  ...{ nominalPower: 2000, sunShare: 100, gridTolerance: 0, onDelay: 0, offDelay: 0 },
  ...{ minRuntime: 0, minOffTime: 0, minPower: null, maxPower: null, safeState: "off" },
  ...{ onManual: "expire", expireAt: "00:00", phaseSwitch: "auto", phaseSwitchDelay: 300 },
};

const TIMERS = {
  ...{ since: null, lastOff: null, pendingOnSince: null, pendingOffSince: null },
  ...{ phasePendingSince: null, lastPhaseSwitch: null, currentRaisedAt: null },
  ...{ currentLoweredAt: null },
  ...{ phaseBlockedUntil: null, limitOffAt: null },
};

/** Schaltgerät mit 2000 W im Kreis „keller“ */
function plug(
  safeState: SafeState,
  on: boolean,
  extra: Partial<AllocConsumer> = {},
): AllocConsumer {
  return {
    ...{ id: "ofen", kind: "switch", mode: "smart", params: { ...PARAMS, safeState }, on },
    ...{ load: on ? 2000 : null, learnedPower: null, reachable: true, path: ["keller"] },
    timers: TIMERS,
    ...extra,
  };
}

/** Wallbox, die mit 10 A dreiphasig lädt, sicherer Zustand „halten“ */
function wallbox(params: Partial<ConsumerParams> = {}, charger: Partial<ChargerInput> = {}) {
  const base = { status: "charging", current: 10, minCurrent: 6, maxCurrent: 16, phases: 3 };
  return plug("hold", true, {
    ...{ id: "auto", kind: "charger", load: 6900 },
    params: { ...PARAMS, nominalPower: null, safeState: "hold", ...params },
    charger: { ...base, switchable: false, ...charger },
  });
}

const rooms = (room: Partial<Headroom> = {}): Headrooms =>
  new Map([["keller", { name: "Keller", w: Infinity, a: Infinity, ...room }]]);

const decide = (consumers: AllocConsumer[], headrooms = rooms()) =>
  safeDecisions(consumers, headrooms, NOW, 120);

/** Entscheidung für einen Verbraucher als `[action, changed, Begründung]` */
function one(consumer: AllocConsumer, headrooms = rooms()) {
  const [decision] = decide([consumer], headrooms).decisions;
  const key = decision?.reason.key.replace("core.reason.", "");
  return [decision?.action, decision?.changed, key];
}

describe("safeDecisions", () => {
  it("nicht erreichbar: bleibt, auch über der Grenze", () => {
    const lost = plug("off", true, { reachable: false });
    expect(one(lost, rooms({ w: 0 }))).toEqual(["on", false, "unreachable"]);
  });

  it("Modus „Aus“ bleibt, sicherer Zustand `off` schaltet aus", () => {
    expect(one(plug("on", false, { mode: "off" }))).toEqual(["off", false, "modeOff"]);
    expect(one(plug("off", true))).toEqual(["off", true, "safeState"]);
    expect(one(plug("off", false))).toEqual(["off", false, "safeState"]);
  });

  const staying: [SafeState, ConsumerMode, string][] = [
    ["on", "smart", "safeState"],
    ["hold", "smart", "safeState"],
    ["off", "on", "modeOn"],
  ];
  for (const [state, mode, why] of staying) {
    it(`läuft (${state}, Modus ${mode}): bleibt an, über der Grenze aus mit Sperre`, () => {
      const running = plug(state, true, { mode });
      expect(one(running, rooms({ w: 2000 }))).toEqual(["on", false, why]);
      expect(one(running, rooms({ w: 1999 }))).toEqual(["off", true, "circuitLimit"]);
      const result = decide([running], rooms({ w: 1999 }));
      expect(result.timers.get("ofen")?.limitOffAt).toBe(NOW);
      expect(result.violations).toEqual([{ consumer: "ofen", node: "keller", mode }]);
    });

    it(`läuft (${state}, Modus ${mode}): bleibt in einem Kreis ohne Messung an`, () => {
      const room = rooms({ w: 0, unmeasured: true });
      expect(one(plug(state, true, { mode }), room)).toEqual(["on", false, why]);
    });
  }

  it("aus, sicherer Zustand `on`: ein, wenn alles gemessen ist und der Bedarf passt", () => {
    expect(one(plug("on", false), rooms({ w: 2000 }))).toEqual(["on", true, "safeState"]);
    expect(one(plug("on", false), rooms({ w: 1999 }))).toEqual(["off", false, "circuitLimit"]);
    const unmeasured = rooms({ w: 9000, unmeasured: true });
    expect(one(plug("on", false), unmeasured)).toEqual(["off", false, "circuitUnmeasured"]);
  });

  it("aus, sicherer Zustand `on`: ohne bekannte Leistung nur ohne Grenze auf dem Pfad", () => {
    const params = { ...PARAMS, nominalPower: null, safeState: "on" as const };
    expect(one(plug("on", false, { params }), rooms({ w: 9000 }))).toEqual([
      ...["off", false, "noPower"],
    ]);
    expect(one(plug("on", false, { params, path: [] }))).toEqual(["on", true, "safeState"]);
  });

  it("aus, sicherer Zustand `on`: nicht während einer Sperre", () => {
    const limited = { ...TIMERS, limitOffAt: NOW - LIMIT_OFF_MS + 1000 };
    const room = rooms({ w: 9000 });
    const held = one(plug("on", false, { timers: limited }), room);
    expect(held).toEqual(["off", false, "circuitLimitHold"]);
    const off = { ...TIMERS, lastOff: NOW - 30_000 };
    expect(one(plug("on", false, { timers: off }), room)).toEqual(["off", false, "minOffTime"]);
    const over = { ...TIMERS, limitOffAt: NOW - LIMIT_OFF_MS };
    expect(one(plug("on", false, { timers: over }), room)).toEqual(["on", true, "safeState"]);
  });

  it("aus: `hold` und Modus „An“ schalten nicht ein", () => {
    expect(one(plug("hold", false))).toEqual(["off", false, "safeState"]);
    expect(one(plug("off", false, { mode: "on" }))).toEqual(["off", false, "modeOn"]);
    const over = one(plug("off", false, { mode: "on" }), rooms({ w: 100 }));
    expect(over).toEqual(["off", false, "circuitLimit"]);
  });

  it("Wallbox mit `maxPower` unter der kleinsten Ladeleistung: aus", () => {
    expect(one(wallbox({ maxPower: 3000 }))).toEqual(["off", true, "chargerBelowMinimum"]);
  });

  it("Wallbox: höchstens der bisherige Strom und der Spielraum gemessener Kreise", () => {
    const value = (room: Partial<Headroom>) => decide([wallbox()], rooms(room)).decisions[0];
    expect(value({ a: 32 })).toMatchObject({ action: "on", value: 10, changed: false });
    expect(value({ a: 8 })).toMatchObject({ action: "on", value: 8, changed: true });
    expect(value({ a: 5 })).toMatchObject({ action: "off", changed: true });
    expect(value({ a: 5, unmeasured: true })).toMatchObject({ action: "on", value: 10 });
    const [capped] = decide([wallbox({ maxPower: 5000 })]).decisions;
    expect(capped).toMatchObject({ action: "on", value: 7, changed: true });
  });

  it("jede Zuteilung belegt die Grenze: von zweien passt nur der erste", () => {
    const pair = (on: boolean) => [plug("on", on, { id: "a" }), plug("on", on, { id: "b" })];
    const actions = (on: boolean) =>
      decide(pair(on), rooms({ w: 3000 })).decisions.map((d) => [d.consumer, d.action]);
    expect(actions(false)).toEqual([
      ["a", "on"],
      ["b", "off"],
    ]);
    expect(actions(true)).toEqual([
      ["a", "on"],
      ["b", "off"],
    ]);
  });

  it("verändert den übergebenen Spielraum nicht", () => {
    const given = rooms({ w: 3000 });
    decide([plug("on", false)], given);
    expect(given.get("keller")?.w).toBe(3000);
  });
});
