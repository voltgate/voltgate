import { describe, expect, it } from "vitest";
import { energyRatios } from "../src/energy-ratios.js";

const totals = { consumption: 5000, gridImport: 1000, pv: 6000, gridExport: 1500 };

describe("energyRatios", () => {
  it("Autarkie und Eigenverbrauch als Anteil", () => {
    expect(energyRatios(totals)).toEqual({ autarky: 0.8, selfConsumption: 0.75 });
  });

  it("ohne Verbrauch keine Autarkie, ohne PV kein Eigenverbrauch", () => {
    expect(energyRatios({ ...totals, consumption: 0 }).autarky).toBeNull();
    expect(energyRatios({ ...totals, consumption: -3 }).autarky).toBeNull();
    expect(energyRatios({ ...totals, pv: 0 }).selfConsumption).toBeNull();
  });

  it("bleibt zwischen 0 und 1", () => {
    // Netzladen der Batterie: mehr Netzbezug als Verbrauch
    expect(energyRatios({ ...totals, gridImport: 9000 }).autarky).toBe(0);
    // Einspeisung aus der Batterie: mehr als die PV
    expect(energyRatios({ ...totals, gridExport: 9000 }).selfConsumption).toBe(0);
    expect(energyRatios({ ...totals, gridImport: -5, gridExport: -5 })).toEqual({
      autarky: 1,
      selfConsumption: 1,
    });
  });
});
