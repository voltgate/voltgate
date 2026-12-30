import type { HistorySeries } from "@voltgate/sdk/schema";
import { describe, expect, it } from "vitest";
import { daySamples, energyBetween, socChange, sumOf } from "../src/samples.js";

const point = (ts: number, avg: number | null) => ({ ts, avg, min: avg, max: avg, energy: null });

describe("Minutenwerte des Tages", () => {
  it("gemeinsame Zeitachse, fehlende Werte als `null`", () => {
    const result: HistorySeries = {
      resolution: "1m",
      series: [
        { key: "pv.power", points: [point(3, 30), point(1, 10)] },
        { key: "grid.power", points: [point(2, 5), point(3, null)] },
      ],
    };
    const samples = daySamples(result);
    expect(samples.timestamps).toEqual([1, 2, 3]);
    expect(samples.values.get("pv.power")).toEqual([10, null, 30]);
    expect(samples.values.get("grid.power")).toEqual([null, 5, null]);
    // Fehlt der erste Schlüssel, ist die Summe eine Lücke; die übrigen zählen dann als 0
    expect(sumOf(samples, ["pv.power", "grid.power"])).toEqual([10, null, 30]);
    expect(sumOf(samples, ["unbekannt"])).toEqual([null, null, null]);
  });

  it("Energie: Mittelwerte / 60 von `from` bis vor `to`, getrennt nach Vorzeichen", () => {
    const hour = Array<number>(60).fill(1200);
    expect(energyBetween([...hour, 9999], 0, 60)).toEqual({ positive: 1200, negative: 0 });
    expect(energyBetween([600, 600, -300, 0], 0, 4)).toEqual({ positive: 20, negative: 5 });
    expect(energyBetween([600, 600, -300, 0], 1, 2)).toEqual({ positive: 10, negative: 0 });
  });

  it("Lücken zählen nicht, ohne jeden Wert `null`", () => {
    expect(energyBetween([60, null, 60], 0, 3)).toEqual({ positive: 2, negative: 0 });
    expect(energyBetween([null, null, 60], 0, 2)).toBeNull();
    expect(energyBetween([0, 0], 0, 2)).toEqual({ positive: 0, negative: 0 });
  });

  it("Ladestand: erster und letzter bekannter Wert im Bereich", () => {
    const soc = [null, 20, 30, null, 60, null, 90];
    expect(socChange(soc, 0, 6)).toBe(40);
    expect(socChange(soc, 2, 4)).toBe(0);
    expect(socChange(soc, 5, 6)).toBeNull();
  });
});
