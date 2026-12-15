import type { EnergyReport, HistorySeries } from "@voltgate/sdk/schema";
import { describe, expect, it } from "vitest";
import {
  barsOf,
  chartData,
  duration,
  money,
  percent,
  seriesDefs,
  sessionQuery,
  shiftDate,
} from "../src/model.js";

const t = (key: string, params?: Record<string, string | number>) =>
  params ? `${key} ${JSON.stringify(params)}` : key;

const totals = {
  ...{ gridImport: 0, gridExport: 0, pv: 0, batteryCharge: 0, batteryDischarge: 0 },
  ...{ consumption: 0, consumers: {}, cost: null },
};

describe("Modell der Historie", () => {
  it("Reihen der Anlage und der Verbraucher", () => {
    const defs = seriesDefs(t, [{ id: "wallbox", name: "Wallbox" }]);
    expect(defs.map((d) => d.key)).toEqual([
      "pv.power",
      "grid.power",
      "battery.power",
      "home.power",
      "consumer:wallbox.power",
    ]);
  });

  it("gemeinsame Zeitachse mit Lücken", () => {
    const result: HistorySeries = {
      resolution: "1m",
      series: [
        { key: "pv.power", points: [{ ts: 1, avg: 10, min: 10, max: 10, energy: null }] },
        { key: "grid.power", points: [{ ts: 2, avg: -5, min: -5, max: -5, energy: null }] },
      ],
    };
    const data = chartData(result, seriesDefs(t, []));
    expect(data.timestamps).toEqual([1, 2]);
    expect(data.series[0]).toMatchObject({ color: "pv", values: [10, null] });
    expect(data.series[1]?.values).toEqual([null, -5]);
  });

  it("Balken: Verbrauch aus Eigenversorgung und Netzbezug", () => {
    const report = {
      period: "week",
      buckets: [
        { start: 0, label: "2026-06-01", ...totals, pv: 4000, consumption: 3000, gridImport: 1000 },
        { start: 1, label: "2026-06-02", ...totals, pv: 0, consumption: 2000, gridImport: 2000 },
      ],
    } as unknown as EnergyReport;
    const { bars, max } = barsOf(report, t, "de");
    expect(max).toBe(4000);
    expect(bars[0]).toMatchObject({ pv: 4000, self: 2000, grid: 1000 });
    expect(bars[0]?.label).toMatch(/^Mo/);
    expect(bars[1]).toMatchObject({ self: 0, grid: 2000 });
  });

  it("blättert über Tage, Wochen, Monate und Jahre", () => {
    expect(shiftDate("2026-03-31", "day", 1)).toBe("2026-04-01");
    expect(shiftDate("2026-06-03", "week", -1)).toBe("2026-05-27");
    expect(shiftDate("2026-01-31", "month", 1)).toBe("2026-02-01");
    expect(shiftDate("2026-06-03", "year", -1)).toBe("2025-01-01");
  });

  it("Texte: Prozent, Geld, Dauer, Abfrage", () => {
    // ICU trennt mit schmalem Leerzeichen
    const plain = (text: string) => text.replace(/\s/gu, " ");
    expect(plain(percent(0.756, "de"))).toBe("76 %");
    expect(percent(null, "de")).toBe("–");
    expect(plain(money(1.5, "EUR", "de"))).toBe("1,50 €");
    expect(duration(3_900)).toBe("1:05");
    expect(sessionQuery("wallbox", 1, 2)).toBe("?consumer=wallbox&from=1&to=2");
    expect(sessionQuery("", null, null)).toBe("");
  });
});
