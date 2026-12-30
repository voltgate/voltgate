import { describe, expect, it } from "vitest";
import {
  RUN_PAUSE_MAX_MS,
  runSourceOf,
  RunTracker,
  type RunInput,
  type RunsState,
} from "../../src/events/run-tracker.js";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const STEP = 10_000;
const DELAY = 5 * MINUTE;

/** Spielt Zyklen alle 10 s ab und sammelt die Meldungen mit dem Zeitpunkt in Minuten */
function player(base: Pick<RunInput, "source">, state?: { stored: RunsState; now: number }) {
  const tracker = new RunTracker();
  let now = state?.now ?? 0;
  if (state) tracker.restore(state.stored, now);
  const changes: { at: number; kind: string; minutes: number | null; wh: number | null }[] = [];
  const play = (minutes: number, input: Partial<RunInput>) => {
    for (const end = now + minutes * MINUTE; now < end; now += STEP) {
      const full: RunInput = {
        ...{ asset: "a", name: "A", active: null, paused: false, power: null, delayMs: DELAY },
        ...{ ...base, ...input },
      };
      for (const { kind, record } of tracker.update([full], now).changes) {
        const minutes =
          record.end === null ? null : Math.round((record.end - record.start) / MINUTE);
        const wh = record.energyWh === null ? null : Math.round(record.energyWh);
        changes.push({ at: now / MINUTE, kind, minutes, wh });
      }
    }
  };
  const kinds = () => changes.map((change) => change.kind);
  return { tracker, play, changes, kinds, now: () => now };
}

const on = (power: number) => ({ active: true, power });
const off = (power: number) => ({ active: false, power });

describe("runSourceOf", () => {
  it("nimmt Wallbox vor Messung vor Schalter", () => {
    expect(runSourceOf(["meter.power@1", "charger@1"])).toBe("charger");
    expect(runSourceOf(["switch@1", "meter.power@1"])).toBe("power");
    expect(runSourceOf(["switch@1"])).toBe("switch");
    expect(runSourceOf(["battery@1"])).toBeNull();
  });
});

describe("RunTracker mit Leistungsmessung", () => {
  it("meldet einen Waschgang mit Pausen einmal, das Ende ist der letzte Wert darüber", () => {
    const { play, changes } = player({ source: "power" });
    play(10, off(2));
    play(60, on(600));
    play(4, off(3));
    play(56, on(600));
    play(20, off(2));
    expect(changes.map(({ at, kind }) => [Math.round(at), kind])).toEqual([
      [11, "started"],
      [135, "finished"],
    ]);
    expect(changes[1]?.minutes).toBe(120);
    expect(changes[1]?.wh).toBeGreaterThan(1150);
    expect(changes[1]?.wh).toBeLessThan(1170);
  });

  it("zählt einen Ausschlag unter 1 min nicht als Lauf", () => {
    const { play, changes } = player({ source: "power" });
    play(0.5, on(2000));
    play(30, off(0));
    expect(changes).toEqual([]);
  });

  it("hält den Lauf bei einem Ausfall mitten im Lauf und zählt die Lücke nicht als Energie", () => {
    const { play, changes, kinds } = player({ source: "power" });
    play(30, on(600));
    play(120, {});
    expect(kinds()).toEqual(["started"]);
    play(30, on(600));
    play(10, off(0));
    expect(kinds()).toEqual(["started", "finished"]);
    expect(changes[1]?.wh).toBeLessThan(610);
  });

  it("beginnt die Wartezeit nach einem Ausfall kurz vor dem Ende neu", () => {
    const { play, changes, kinds } = player({ source: "power" });
    play(30, on(600));
    play(4, off(0));
    play(60, {});
    play(4, off(0));
    expect(kinds()).toEqual(["started"]);
    play(2, off(0));
    expect(kinds()).toEqual(["started", "finished"]);
    expect(changes[1]?.minutes).toBe(30);
  });

  it("verwirft einen begonnenen Lauf ohne aktuelle Werte", () => {
    const { play, changes } = player({ source: "power" });
    play(0.5, on(600));
    play(0.5, {});
    play(0.5, on(600));
    play(10, off(0));
    expect(changes).toEqual([]);
  });

  it("hält den Lauf, solange voltgate das Gerät ausgeschaltet hat", () => {
    const { play, changes, kinds } = player({ source: "power" });
    play(30, on(600));
    play(180, { ...off(0), paused: true });
    play(30, on(600));
    expect(kinds()).toEqual(["started"]);
    play(10, off(0));
    expect(kinds()).toEqual(["started", "finished"]);
    expect(changes[1]?.minutes).toBe(240);
  });

  it("beginnt keinen Lauf in einer Pause und verwirft ihn nach mehr als 12 h Pause", () => {
    const { tracker, play, kinds } = player({ source: "power" });
    play(5, { ...on(600), paused: true });
    expect(kinds()).toEqual([]);
    play(30, on(600));
    play(RUN_PAUSE_MAX_MS / MINUTE - 1, { ...off(0), paused: true });
    expect(tracker.isRunning("a")).toBe(true);
    play(2, { ...off(0), paused: true });
    expect(tracker.isRunning("a")).toBe(false);
    play(10, off(0));
    expect(kinds()).toEqual(["started"]);
  });

  it("vergisst Verbraucher, die es nicht mehr gibt oder deren Art wechselt", () => {
    const { tracker, play, kinds, now } = player({ source: "power" });
    play(5, on(600));
    expect(tracker.update([], now())).toEqual({ changes: [], dirty: true });
    expect(tracker.isRunning("a")).toBe(false);
    play(5, on(600));
    play(1, { source: "switch", active: false });
    expect(kinds()).toEqual(["started", "started"]);
  });
});

describe("RunTracker nur mit Schalter", () => {
  it("meldet Ein- und Ausschalten sofort, ohne Energie", () => {
    const { play, changes } = player({ source: "switch" });
    play(1, { active: false });
    play(30, { active: true });
    play(1, { active: false });
    expect(changes).toEqual([
      { at: 1, kind: "started", minutes: null, wh: null },
      { at: 31, kind: "finished", minutes: 30, wh: null },
    ]);
  });

  it("hält beim Abschalten durch voltgate, von Hand ist es fertig", () => {
    const { play, kinds } = player({ source: "switch" });
    play(30, { active: true });
    play(60, { active: false, paused: true });
    expect(kinds()).toEqual(["started"]);
    play(1, { active: false });
    expect(kinds()).toEqual(["started", "finished"]);
  });
});

describe("RunTracker mit Wallbox", () => {
  const charging = { active: true, plugged: true, complete: false, power: 11_000 };
  const connected = { active: false, plugged: true, complete: false, power: 0 };
  const complete = { ...connected, complete: true };
  const idle = { ...connected, plugged: false };

  it("meldet „fertig“ nach der Wartezeit, nicht bei kurzem complete im Phasenwechsel", () => {
    const { play, changes } = player({ source: "charger" });
    play(10, idle);
    play(60, charging);
    play(1, complete);
    play(59, charging);
    play(10, complete);
    expect(changes.map(({ kind, minutes }) => [kind, minutes])).toEqual([
      ["started", null],
      ["finished", 120],
    ]);
  });

  it("hält den Lauf, solange das Laden pausiert oder die Wallbox gesperrt ist", () => {
    const { play, kinds } = player({ source: "charger" });
    play(30, charging);
    // `complete` ohne Freigabe kommt als `complete: false`
    play(20 * 60, connected);
    play(30, charging);
    expect(kinds()).toEqual(["started"]);
  });

  it("meldet nichts beim Abstecken vor dem Ende", () => {
    const { play, kinds } = player({ source: "charger" });
    play(30, charging);
    play(4, complete);
    play(10, idle);
    expect(kinds()).toEqual(["started"]);
    play(5, charging);
    expect(kinds()).toEqual(["started", "started"]);
  });

  it("meldet Nachladen nicht, auch nicht nach einem Neustart am nächsten Tag", () => {
    const first = player({ source: "charger" });
    first.play(30, charging);
    first.play(10, complete);
    first.play(5, charging);
    first.play(10, complete);
    expect(first.kinds()).toEqual(["started", "finished"]);
    const stored = first.tracker.state(first.now());
    const next = player({ source: "charger" }, { stored, now: first.now() + 24 * HOUR });
    next.play(5, charging);
    next.play(10, complete);
    expect(next.kinds()).toEqual([]);
    next.play(1, idle);
    next.play(5, charging);
    expect(next.kinds()).toEqual(["started"]);
  });

  it("meldet nichts, wenn das Auto beim Anstecken schon voll ist", () => {
    const { play, changes } = player({ source: "charger" });
    play(1, idle);
    play(60, complete);
    expect(changes).toEqual([]);
  });

  it("behandelt error wie fehlende Werte, mitten im Laden und nach „fertig“", () => {
    const error = { active: null, power: null };
    const { play, kinds } = player({ source: "charger" });
    play(30, charging);
    play(30, error);
    play(30, charging);
    play(10, complete);
    expect(kinds()).toEqual(["started", "finished"]);
    play(30, error);
    play(10, charging);
    play(10, complete);
    expect(kinds()).toEqual(["started", "finished"]);
  });
});

describe("RunTracker.restore", () => {
  const washing = () => {
    const first = player({ source: "power" });
    first.play(30, on(600));
    return { stored: first.tracker.state(first.now()), now: first.now() };
  };

  it("setzt einen Lauf fort, ohne ihn erneut zu melden", () => {
    const next = player({ source: "power" }, washing());
    next.play(30, on(600));
    next.play(10, off(0));
    expect(next.changes.map(({ kind, minutes }) => [kind, minutes])).toEqual([["finished", 60]]);
    expect(next.changes[0]?.wh).toBeGreaterThan(590);
  });

  it("beginnt eine Wartezeit neu und verwirft einen erst begonnenen Lauf", () => {
    const first = player({ source: "power" });
    first.play(30, on(600));
    first.play(4, off(0));
    const stored = first.tracker.state(first.now());
    const next = player({ source: "power" }, { stored, now: first.now() + HOUR });
    next.play(4, off(0));
    expect(next.kinds()).toEqual([]);
    next.play(2, off(0));
    expect(next.kinds()).toEqual(["finished"]);

    const begun = player({ source: "power" });
    begun.play(0.5, on(600));
    const state = { stored: begun.tracker.state(begun.now()), now: begun.now() + HOUR };
    const after = player({ source: "power" }, state);
    after.play(0.5, on(600));
    after.play(10, off(0));
    expect(after.kinds()).toEqual([]);
  });

  it("verwirft einen Stand, der vor mehr als 12 h gespeichert wurde", () => {
    const { stored, now } = washing();
    const next = player({ source: "power" }, { stored, now: now + 13 * HOUR });
    next.play(10, off(0));
    expect(next.kinds()).toEqual([]);
  });

  it("begrenzt Zeitpunkte auf jetzt, wenn die Uhr zurückgeht", () => {
    const { stored } = washing();
    const next = player({ source: "power" }, { stored, now: MINUTE });
    next.play(10, off(0));
    expect(next.changes).toEqual([expect.objectContaining({ kind: "finished", minutes: 1 })]);
  });
});
