import { describe, expect, it } from "vitest";
import { sessionFigures, SessionTracker, type SessionInput } from "../../src/history/sessions.js";

const T0 = Date.UTC(2026, 5, 1, 10);
const MIN = 60_000;

function input(active: boolean, power: number | null, consumer = "pump"): SessionInput {
  return { consumer, name: consumer, kind: "switch", active, power };
}

describe("Sitzungen", () => {
  it("Energie und Sonnenanteil von Einschalten bis Ausschalten", () => {
    let n = 0;
    const tracker = new SessionTracker(() => `s${++n}`);
    tracker.update([input(false, 0)], { ts: T0 - MIN, gridShare: 0, price: null });
    for (let i = 0; i <= 60; i++) {
      tracker.update([input(true, 1000)], { ts: T0 + i * MIN, gridShare: 0.25, price: 30 });
    }
    expect(tracker.current()).toHaveLength(1);
    tracker.update([input(false, 0)], { ts: T0 + 61 * MIN, gridShare: 0.25, price: 30 });
    const [session] = tracker.drain();
    expect(session).toMatchObject({ id: "s1", start: T0, end: T0 + 61 * MIN });
    // 60 min mit 1000 W, dazu die letzte Minute mit dem Abfall auf 0 W (500 W im Mittel)
    expect(session?.energy).toBeCloseTo(1000 + 500 / 60, 6);
    const figures = sessionFigures(session, T0 + 61 * MIN);
    expect(figures.solarShare).toBeCloseTo(0.75, 6);
    expect(figures.duration).toBe(61 * 60);
    // Kosten nur für den Netzanteil: 25 % zu 30 ct/kWh → 7,5 ct pro kWh
    expect(figures.avgPrice).toBeCloseTo(7.5, 6);
    expect(tracker.current()).toHaveLength(0);
  });

  it("schreibt offene Sitzungen bei jedem drain, geschlossene nur einmal", () => {
    const tracker = new SessionTracker(() => "id");
    tracker.update([input(true, 500)], { ts: T0, gridShare: 0, price: null });
    tracker.update([input(true, 500)], { ts: T0 + MIN, gridShare: 0, price: null });
    const open = tracker.drain();
    expect(open).toHaveLength(1);
    expect(open[0]?.end).toBeNull();
    expect(open[0]?.cost).toBeNull();
    expect(tracker.drain()).toHaveLength(1);
    tracker.update([], { ts: T0 + 2 * MIN, gridShare: 0, price: null });
    expect(tracker.drain()[0]?.end).toBe(T0 + 2 * MIN);
    expect(tracker.drain()).toHaveLength(0);
  });

  it("zählt Lücken über 5 min und fehlende Leistung nicht", () => {
    const tracker = new SessionTracker(() => "id");
    tracker.update([input(true, 1000)], { ts: T0, gridShare: 0, price: null });
    tracker.update([input(true, 1000)], { ts: T0 + 10 * MIN, gridShare: 0, price: null });
    tracker.update([input(true, null)], { ts: T0 + 11 * MIN, gridShare: 0, price: null });
    expect(tracker.current()[0]?.energy).toBe(0);
  });
});
