import { describe, expect, it } from "vitest";
import { STARTUP_CYCLES, StartupGate } from "../../src/control/startup.js";

describe("StartupGate", () => {
  it("gibt nach zwei Zyklen mit gutem Netzwert frei, ab dem dritten Zyklus", () => {
    const gate = new StartupGate();
    expect(STARTUP_CYCLES).toBe(2);
    expect(gate.passed(true)).toBe(false);
    expect(gate.passed(true)).toBe(false);
    expect(gate.passed(true)).toBe(true);
    expect(gate.passed(false)).toBe(true);
  });

  // Ein schlechter Zyklus zählt nicht, setzt aber den Zähler auch nicht zurück
  it("ein Zyklus ohne guten Netzwert zählt nicht mit", () => {
    const gate = new StartupGate();
    expect(gate.passed(true)).toBe(false);
    expect(gate.passed(false)).toBe(false);
    expect(gate.passed(true)).toBe(false);
    expect(gate.passed(false)).toBe(true);
  });
});
