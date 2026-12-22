import { describe, expect, it } from "vitest";
import {
  applyDecision,
  initialState,
  LEARN_MIN_POWER,
  observe,
} from "../../src/control/consumer-state.js";

const T0 = 1_000_000;
const HOUR = 3_600_000;

describe("consumer-state: observe", () => {
  it("übernimmt Ein- und Ausschalten mit since und lastOff", () => {
    const on = observe(initialState(), { on: true, power: 1000 }, T0, true);
    expect(on).toMatchObject({ on: true, since: T0, lastOff: null });
    const still = observe(on, { on: true, power: 1000 }, T0 + 10_000, true);
    expect(still.since).toBe(T0);
    const off = observe(still, { on: false, power: 0 }, T0 + 20_000, true);
    expect(off).toMatchObject({ on: false, since: T0, lastOff: T0 + 20_000 });
  });

  it("lernt die Leistung als gleitenden Mittelwert, nur über LEARN_MIN_POWER", () => {
    let state = observe(initialState(), { on: true, power: 2000 }, T0, true);
    expect(state.learnedPower).toBe(2000);
    state = observe(state, { on: true, power: 1000 }, T0 + 10_000, true);
    expect(state.learnedPower).toBe(1800);
    state = observe(state, { on: true, power: LEARN_MIN_POWER - 1 }, T0 + 20_000, true);
    expect(state.learnedPower).toBe(1800);
    state = observe(state, { on: false, power: 0 }, T0 + 30_000, true);
    expect(state.learnedPower).toBe(1800);
  });

  it("zählt die Energie der Sitzung und beginnt beim Einschalten neu", () => {
    let state = observe(initialState(), { on: true, power: 1000 }, T0, true);
    state = observe(state, { on: true, power: 1000 }, T0 + HOUR / 2, true);
    expect(state.sessionEnergy).toBeCloseTo(500);
    state = observe(state, { on: false, power: 0 }, T0 + HOUR, true);
    expect(state.sessionEnergy).toBeCloseTo(500);
    state = observe(state, { on: true, power: 2000 }, T0 + 2 * HOUR, true);
    expect(state.sessionEnergy).toBeCloseTo(2000 * 1);
    expect(state.since).toBe(T0 + 2 * HOUR);
  });

  it("folgt im dry-run (followDevice false) nicht dem Gerät", () => {
    const state = observe(initialState(), { on: true, power: 500 }, T0, false);
    expect(state).toMatchObject({ on: false, since: null });
    expect(state.learnedPower).toBe(500);
  });

  it("ein unbekannter Zustand ändert nichts", () => {
    const on = observe(initialState(), { on: true, power: 100 }, T0, true);
    expect(observe(on, { on: null, power: null }, T0 + 1000, true)).toMatchObject({
      on: true,
      since: T0,
    });
  });
});

describe("consumer-state: applyDecision", () => {
  it("übernimmt im dry-run die Entscheidung als Zustand", () => {
    const decision = { consumer: "x", changed: true, reason: { key: "core.reason.surplus" } };
    const on = applyDecision(initialState(), { ...decision, action: "on" }, T0);
    expect(on).toMatchObject({ on: true, since: T0, sessionEnergy: 0 });
    const off = applyDecision(on, { ...decision, action: "off" }, T0 + 5000);
    expect(off).toMatchObject({ on: false, lastOff: T0 + 5000 });
    expect(applyDecision(off, { ...decision, action: "off" }, T0 + 9000)).toBe(off);
  });
});
