import { describe, expect, it } from "vitest";
import { STARTUP_CYCLES, STARTUP_MIN_MS, StartupGate } from "../../src/control/startup.js";

/** Zyklen im Abstand `ms` mit gutem Netzwert; liefert die Zeit der ersten Freigabe [s] */
function releasedAt(gate: StartupGate, ms: number, start = 0): number {
  for (let now = start; ; now += ms) if (gate.passed(true, now)) return (now - start) / 1000;
}

describe("StartupGate", () => {
  it("gibt nach zwei guten Zyklen und mindestens 10 s frei", () => {
    expect([STARTUP_CYCLES, STARTUP_MIN_MS]).toEqual([2, 10_000]);
    expect(releasedAt(new StartupGate(), 2000)).toBe(10);
    // Takt 10 s: ab dem dritten Zyklus
    expect(releasedAt(new StartupGate(), 10_000)).toBe(20);
  });

  it("bleibt danach frei, auch ohne guten Netzwert; `reset` beginnt neu", () => {
    const gate = new StartupGate();
    releasedAt(gate, 10_000);
    expect(gate.passed(false, 30_000)).toBe(true);
    gate.reset();
    expect(releasedAt(gate, 2000, 100_000)).toBe(10);
    gate.reset();
    expect(releasedAt(gate, 10_000, 200_000)).toBe(20);
  });

  // Ein schlechter Zyklus zählt nicht, setzt aber den Zähler auch nicht zurück
  it("ein Zyklus ohne guten Netzwert zählt nicht mit", () => {
    const gate = new StartupGate();
    expect(gate.passed(true, 0)).toBe(false);
    expect(gate.passed(false, 10_000)).toBe(false);
    expect(gate.passed(true, 20_000)).toBe(false);
    expect(gate.passed(false, 30_000)).toBe(true);
  });
});
