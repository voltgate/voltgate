import { describe, expect, it } from "vitest";
import {
  applyDecision,
  initialState,
  LEARN_MIN_POWER,
  observe,
  restoredState,
  timesOf,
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

describe("consumer-state: restoredState", () => {
  const stored = {
    on: true,
    since: T0 - 30_000,
    lastOff: T0 - 90_000,
    lastPhaseSwitch: T0 - 5000,
    limitOffAt: T0 - 90_000,
  };

  it("behält Zustand und Zeiten, wenn das Gerät denselben Zustand meldet", () => {
    const restored = restoredState(stored, T0);
    expect(restored).toMatchObject(stored);
    expect(observe(restored, { on: true, power: 500 }, T0, true)).toMatchObject(stored);
    expect(timesOf(restored)).toEqual(stored);
  });

  it("ein anderer Zustand am Gerät gilt ab jetzt", () => {
    const off = observe(restoredState(stored, T0), { on: false, power: 0 }, T0, true);
    expect(off).toMatchObject({ on: false, since: T0 - 30_000, lastOff: T0 });
    const wasOff = { ...stored, on: false };
    const on = observe(restoredState(wasOff, T0), { on: true, power: 500 }, T0, true);
    expect(on).toMatchObject({ on: true, since: T0, lastOff: T0 - 90_000 });
  });

  it("begrenzt Zeitpunkte aus der Zukunft auf jetzt", () => {
    const future = { on: false, since: null, lastOff: T0 + HOUR, lastPhaseSwitch: T0 + 1 };
    expect(restoredState(future, T0)).toMatchObject({
      since: null,
      lastOff: T0,
      lastPhaseSwitch: T0,
    });
  });

  it("Sperre an der Grenze: höchstens jetzt, alte Einträge ohne das Feld gelten als `null`", () => {
    expect(restoredState({ ...stored, limitOffAt: T0 + HOUR }, T0).limitOffAt).toBe(T0);
    const old = { on: false, since: null, lastOff: T0 - 1000, lastPhaseSwitch: null };
    expect(restoredState(old, T0).limitOffAt).toBeNull();
  });

  it("ohne Eintrag: aus seit dem Start; eine spätere Meldung „an“ setzt since", () => {
    const start = restoredState(undefined, T0);
    expect(start).toMatchObject({ on: false, since: null, lastOff: T0 });
    // Im ersten Zyklus nicht erreichbar, im zweiten an
    const unknown = observe(start, { on: null, power: null }, T0, true);
    expect(unknown).toMatchObject({ on: false, lastOff: T0 });
    const on = observe(unknown, { on: true, power: 800 }, T0 + 10_000, true);
    expect(on).toMatchObject({ on: true, since: T0 + 10_000, lastOff: T0 });
  });
});
