import type { Quality } from "@voltgate/sdk/schema";
import { beforeEach, describe, expect, it } from "vitest";
import { CHARGE_LIMIT_MS, CHARGE_RELIEF_MS } from "../../src/control/charge-limit.js";
import { ChargeLocks } from "../../src/control/charge-locks.js";
import type { ProcessImage, Reading } from "../../src/control/process-image.js";
import { node } from "./plant.js";

const NODES = [
  node("netz", "grid", null, {
    ...{ device: "z", capability: "meter.power@1", settings: { maxPower: 5000 } },
  }),
  node("akku", "storage", "netz", { device: "akku", capability: "battery@1" }),
];

interface State {
  grid: number;
  gridTs: number;
  power: number;
  powerTs: number;
  quality: Quality;
  mode: string;
}

let locks: ChargeLocks;
let now: number;
let state: State;

beforeEach(() => {
  locks = new ChargeLocks();
  now = 0;
  state = { grid: 6000, gridTs: 0, power: -4000, powerTs: 0, quality: "good", mode: "charge" };
});

function image(): ProcessImage {
  const reading = (value: unknown, ts = now, quality: Quality = "good"): Reading => ({
    ...{ value, ts, quality },
  });
  const battery = new Map([
    ["battery@1/power", reading(state.power, state.powerTs, state.quality)],
    ["battery.control@1/mode", reading(state.mode)],
  ]);
  const meter = new Map([["meter.power@1/power", reading(state.grid, state.gridTs)]]);
  return {
    ts: now,
    nodes: new Map([
      ["netz", meter],
      ["akku", battery],
    ]),
  };
}

/** Zyklus nach `ms`; geänderte Werte sind jetzt gemessen */
function step(ms: number, change: Partial<State> = {}) {
  now += ms;
  if (change.grid !== undefined) change = { gridTs: now, ...change };
  if (change.power !== undefined) change = { powerTs: now, ...change };
  Object.assign(state, change);
  return locks.update(NODES, image());
}

const shift = () => locks.shifts(image()).get("akku");

describe("ChargeLocks: Sperre", () => {
  it("beginnt einmal bei der Überlastung und endet nach 5 min", () => {
    expect(step(0)).toEqual([{ storage: "akku", node: "netz" }]);
    expect(step(10_000)).toEqual([]);
    step(0, { mode: "normal", power: 0, grid: 2000 });
    now = CHARGE_LIMIT_MS - 1000;
    expect(locks.reasons(NODES, now).get("akku")).toEqual({
      key: "core.reason.batteryChargeLimited",
      params: { circuit: "netz", seconds: 1 },
    });
    expect(locks.reasons(NODES, CHARGE_LIMIT_MS).size).toBe(0);
  });

  it("ein Verbraucher, der ohne das Netzladen passt, beginnt sie ebenfalls", () => {
    step(0, { grid: 4500 });
    const violation = { consumer: "ofen", node: "netz", mode: "on" as const };
    expect(locks.yieldTo([violation], NODES, image())).toEqual([]);
    const start = { storage: "akku", node: "netz", consumer: "ofen" };
    expect(locks.yieldTo([{ ...violation, yields: true }], NODES, image())).toEqual([start]);
  });

  it("vergisst entfernte Speicher", () => {
    step(0);
    locks.forget(new Set(["netz"]));
    expect(locks.reasons(NODES, now).size).toBe(0);
    expect(locks.peakOf("akku")).toBe(0);
    expect(shift()).toBeUndefined();
  });
});

describe("ChargeLocks: Entlastung", () => {
  it("gilt ohne Überlastung, solange der Speicher lädt", () => {
    for (let i = 0; i < 20; i++) step(10_000, { grid: 4500, power: -3900 });
    expect(shift()).toEqual({ delta: -3900, power: 0 });
    expect(locks.peakOf("akku")).toBe(4000 - 100);
  });

  it("endet mit dem ersten Zählerwert nach dem Abfall der Batterieleistung", () => {
    step(0);
    step(2000, { mode: "normal" });
    expect(shift()).toEqual({ delta: -4000, power: 0 });
    step(2000, { power: 0 });
    expect(shift()).toEqual({ delta: -4000, power: 0 });
    step(2000, { grid: 2000 });
    expect(shift()).toBeUndefined();
  });

  it("gilt auch nach dem gewöhnlichen Ende, bis der Zähler nachkommt", () => {
    step(0, { grid: 4500 });
    step(2000, { mode: "normal", power: 500 });
    expect(shift()).toEqual({ delta: -4000, power: 500 });
    step(2000, { grid: 100 });
    expect(shift()).toBeUndefined();
  });

  it("endet nach 60 s, wenn der Zähler nicht neu misst", () => {
    step(0);
    step(2000, { mode: "normal", power: 0 });
    step(CHARGE_RELIEF_MS - 3000);
    expect(shift()).toBeDefined();
    step(1000);
    expect(shift()).toBeUndefined();
  });

  it("normal wirkt nicht: nach 60 s zählt die wirkliche Last, auch nach der nächsten Sperre", () => {
    step(0);
    step(CHARGE_RELIEF_MS - 1000);
    expect(shift()).toBeDefined();
    step(1000);
    expect(shift()).toBeUndefined();
    expect(step(CHARGE_LIMIT_MS)).toHaveLength(1);
    expect(shift()).toBeUndefined();
    step(2000, { mode: "normal", power: 0, grid: 2000 });
    step(2000, { mode: "charge", power: -4000, grid: 4500 });
    expect(shift()).toEqual({ delta: -4000, power: 0 });
  });

  it("lädt der Speicher während der Sperre wieder, zählt nach 60 s die wirkliche Last", () => {
    step(0);
    step(2000, { mode: "normal", power: 0 });
    step(2000, { grid: 2000 });
    expect(step(2000, { mode: "charge", power: -4000, grid: 6000 })).toEqual([]);
    expect(shift()).toEqual({ delta: -4000, power: 0 });
    step(CHARGE_RELIEF_MS);
    expect(shift()).toBeUndefined();
  });

  it("ein kurz fehlender Messwert beendet die Entlastung nicht", () => {
    step(0, { grid: 4500 });
    step(10_000, { quality: "stale" });
    expect(shift()).toEqual({ delta: -4000, power: 0 });
    step(10_000, { quality: "good" });
    step(CHARGE_RELIEF_MS);
    expect(shift()).toEqual({ delta: -4000, power: 0 });
  });
});
