import { describe, expect, it } from "vitest";
import { csvField, seriesCsv } from "../../src/history/csv.js";

describe("seriesCsv", () => {
  it("schreibt eine Zeile je Zeitpunkt mit allen Reihen in der Zeitzone", () => {
    const point = (ts: number, avg: number | null) => ({
      ts,
      avg,
      min: null,
      max: null,
      energy: null,
    });
    const csv = seriesCsv(
      {
        resolution: "1m",
        series: [
          { key: "pv.power", points: [point(0, 1234.56), point(60_000, 1300)] },
          { key: "battery.soc", points: [point(60_000, 55.04)] },
        ],
      },
      "Europe/Berlin",
    );
    expect(csv).toBe(
      "time,pv.power,battery.soc\r\n" +
        "1970-01-01 01:00:00,1234.6,\r\n" +
        "1970-01-01 01:01:00,1300,55\r\n",
    );
  });

  it("entschärft Formelzeichen in den Schlüsseln", () => {
    const csv = seriesCsv({ resolution: "1m", series: [{ key: "=1+1", points: [] }] }, "UTC");
    expect(csv).toBe("time,'=1+1\r\n");
    expect(csvField('a"b')).toBe('"a""b"');
  });
});
