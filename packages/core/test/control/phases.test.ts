import { describe, expect, it } from "vitest";
import { choosePhases, type PhaseInput, type PhaseTimers } from "../../src/control/phases.js";

const AUTO: PhaseInput = {
  setting: "auto",
  delay: 300,
  gap: 300,
  switchable: true,
  phases: 3,
  minCurrent: 6,
  onePhaseFrom: 1380,
  maxPhases: 3,
};
const FRESH: PhaseTimers = { phasePendingSince: null, lastPhaseSwitch: null };
/** Überschuss für 1 Phase (6 A × 230 V = 1380 W), nicht für 3 (4140 W) */
const ONE_PHASE = 2000;
const THREE_PHASES = 5000;

describe("choosePhases", () => {
  it("fest eingestellte Phasen gelten sofort", () => {
    const fixed = choosePhases({ ...AUTO, setting: "1" }, THREE_PHASES, 1000, FRESH);
    expect(fixed).toEqual({
      phases: 1,
      timers: { phasePendingSince: null, lastPhaseSwitch: 1000 },
    });
    const same = choosePhases({ ...AUTO, setting: "3" }, ONE_PHASE, 1000, FRESH);
    expect(same.phases).toBe(3);
  });

  it("`maxPhases` 1: bei `auto` nach der Verzögerung eine Phase, bei viel und ohne Überschuss", () => {
    const limited: PhaseInput = { ...AUTO, maxPhases: 1 };
    for (const surplus of [20_000, 0]) {
      const first = choosePhases(limited, surplus, 0, FRESH);
      expect(first.phases).toBe(3);
      expect(choosePhases(limited, surplus, 300_000, first.timers).phases).toBe(1);
      expect(choosePhases({ ...limited, phases: 1 }, surplus, 0, FRESH).phases).toBe(1);
    }
    expect(choosePhases({ ...limited, setting: "3" }, 0, 0, FRESH).phases).toBe(3);
  });

  it("`auto` wechselt erst nach der Verzögerung", () => {
    const first = choosePhases(AUTO, ONE_PHASE, 0, FRESH);
    expect(first).toEqual({
      phases: 3,
      timers: { phasePendingSince: 0, lastPhaseSwitch: null },
      pending: { phases: 1, seconds: 300 },
    });
    expect(choosePhases(AUTO, ONE_PHASE, 299_000, first.timers).phases).toBe(3);
    const switched = choosePhases(AUTO, ONE_PHASE, 300_000, first.timers);
    expect(switched).toEqual({
      phases: 1,
      timers: { phasePendingSince: null, lastPhaseSwitch: 300_000 },
    });
  });

  it("auf drei Phasen erst mit 500 W über der Mindestleistung, zurück bei weniger als ihr", () => {
    const late = { phasePendingSince: 0, lastPhaseSwitch: null };
    const phasesAt = (phases: 1 | 3, surplus: number) =>
      choosePhases({ ...AUTO, phases }, surplus, 300_000, late).phases;
    expect([4140, 4639, 4640].map((surplus) => phasesAt(1, surplus))).toEqual([1, 1, 3]);
    expect([4140, 4139].map((surplus) => phasesAt(3, surplus))).toEqual([3, 1]);
    expect(choosePhases({ ...AUTO, phases: 1 }, 4640, 0, FRESH).phases).toBe(1);
  });

  it("ein Rückgang des Überschusses vor Ablauf setzt die Verzögerung zurück", () => {
    const first = choosePhases(AUTO, ONE_PHASE, 0, FRESH);
    const back = choosePhases(AUTO, THREE_PHASES, 100_000, first.timers);
    expect(back.timers.phasePendingSince).toBeNull();
  });

  it("höchstens ein Wechsel je Verzögerung", () => {
    const after = { phasePendingSince: 0, lastPhaseSwitch: 200_000 };
    const one = { ...AUTO, phases: 1 };
    expect(choosePhases(one, THREE_PHASES, 400_000, after).phases).toBe(1);
    expect(choosePhases(one, THREE_PHASES, 500_000, after).phases).toBe(3);
  });

  it("ohne Verzögerung (lädt nicht) sofort, aber mit Mindestabstand zum vorigen Wechsel", () => {
    const idle = { ...AUTO, delay: 0, gap: 60 };
    expect(choosePhases(idle, ONE_PHASE, 1000, FRESH).phases).toBe(1);
    expect(choosePhases({ ...idle, phases: 1 }, THREE_PHASES, 1000, FRESH).phases).toBe(3);
    const recent = { phasePendingSince: null, lastPhaseSwitch: 1000 };
    const waiting = choosePhases(idle, ONE_PHASE, 31_000, recent);
    expect(waiting).toMatchObject({ phases: 3, pending: { phases: 1, seconds: 30 } });
    expect(choosePhases(idle, ONE_PHASE, 61_000, waiting.timers).phases).toBe(1);
  });

  it("`onePhaseFrom` bestimmt, ab wann eine Phase gilt", () => {
    const shared = { ...AUTO, delay: 0, gap: 60, onePhaseFrom: 690 };
    expect(choosePhases(shared, 700, 0, FRESH).phases).toBe(1);
    expect(choosePhases(shared, 680, 0, FRESH).phases).toBe(3);
  });

  it("eine Wallbox ohne Umschaltung behält ihre Phasen", () => {
    const fixed = { ...AUTO, switchable: false };
    expect(choosePhases(fixed, ONE_PHASE, 1_000_000, FRESH)).toEqual({ phases: 3, timers: FRESH });
  });

  it("reicht der Überschuss für keine Phase, bleibt es", () => {
    expect(choosePhases(AUTO, 500, 1_000_000, FRESH).phases).toBe(3);
    const one = { ...AUTO, phases: 1 };
    expect(choosePhases(one, 500, 1_000_000, FRESH).phases).toBe(1);
  });
});
