import { describe, expect, it } from "vitest";
import { Aggregator, MINUTE_MS, mergeRows, QUARTER_MS } from "../../src/history/aggregate.js";
import { addDays, dayOf, endOfDay, hourOf, startOfDay } from "../../src/history/time.js";

const BERLIN = "Europe/Berlin";
const T0 = Date.UTC(2026, 5, 1, 10, 0, 0);

/** Konstanter Wert alle `stepS` Sekunden von `from` bis `to` (inklusive) */
function feed(
  agg: Aggregator,
  key: string,
  from: number,
  to: number,
  value: (ts: number) => number,
  stepS = 10,
) {
  for (let ts = from; ts <= to; ts += stepS * 1000) agg.add(key, ts, value(ts));
}

function all(agg: Aggregator) {
  return mergeRows(agg.drain(), agg.pending());
}

describe("Aggregation", () => {
  it("1000 W über 15 min ergeben 250 Wh", () => {
    const agg = new Aggregator(() => BERLIN);
    feed(agg, "grid.power", T0, T0 + QUARTER_MS, () => 1000);
    const rows = all(agg);
    const quarter = rows.quarters.find((q) => q.ts === T0);
    expect(quarter?.energy).toBeCloseTo(250, 6);
    expect(quarter?.avg).toBeCloseTo(1000, 6);
    expect(rows.days[0]?.importWh).toBeCloseTo(250, 6);
    expect(rows.days[0]?.exportWh).toBe(0);
    expect(rows.minutes.filter((m) => m.ts < T0 + QUARTER_MS)).toHaveLength(15);
  });

  it("Minuten mit Mittelwert, Minimum und Maximum", () => {
    const agg = new Aggregator(() => BERLIN);
    agg.add("pv.power", T0, 0);
    agg.add("pv.power", T0 + MINUTE_MS, 600);
    const [minute] = all(agg).minutes;
    expect(minute).toMatchObject({ ts: T0, min: 0, max: 600 });
    expect(minute?.avg).toBeCloseTo(300, 6);
  });

  it("trennt Bezug und Einspeisung am Nulldurchgang", () => {
    const agg = new Aggregator(() => BERLIN);
    agg.add("grid.power", T0, 1000);
    agg.add("grid.power", T0 + 2 * MINUTE_MS, -1000);
    const [day] = all(agg).days;
    // Dreiecke: je 1000 W × 60 s / 2 = 8,33 Wh
    expect(day?.importWh).toBeCloseTo(1000 / 120, 6);
    expect(day?.exportWh).toBeCloseTo(1000 / 120, 6);
  });

  it("interpoliert keine Lücken über 5 min", () => {
    const agg = new Aggregator(() => BERLIN);
    agg.add("grid.power", T0, 1000);
    agg.add("grid.power", T0 + 10 * MINUTE_MS, 1000);
    expect(all(agg).days[0]?.importWh).toBe(0);
  });

  it("Kosten aus dem Preis (ct/kWh) für den Bezug", () => {
    const agg = new Aggregator(() => BERLIN);
    for (let ts = T0; ts <= T0 + 3_600_000; ts += 60_000) agg.add("grid.power", ts, 2000, 30);
    const [day] = all(agg).days;
    expect(day?.importWh).toBeCloseTo(2000, 6);
    expect(day?.cost).toBeCloseTo(0.6, 6);
  });

  it("ohne gespeicherte Zeilen beginnen die ersten Intervalle bei null", () => {
    const stored = {
      minuteAt: () => undefined,
      quarterAt: () => undefined,
      dayAt: () => undefined,
    };
    const agg = new Aggregator(() => BERLIN, stored);
    feed(agg, "grid.power", T0, T0 + QUARTER_MS, () => 1000);
    expect(all(agg).days[0]?.importWh).toBeCloseTo(250, 6);
  });

  it("schließt nach einem Neustart nur die ersten Intervalle an gespeicherte Zeilen an", () => {
    const stored = {
      minuteAt: () => ({ key: "grid.power", ts: T0, avg: 0, min: -50, max: 50 }),
      quarterAt: () => ({ key: "grid.power", ts: T0, avg: 2000, energy: 100 }),
      dayAt: () => ({ day: "2026-06-01", key: "grid.power", importWh: 5000, exportWh: 7, cost: 2 }),
    };
    const agg = new Aggregator(() => BERLIN, stored);
    feed(agg, "grid.power", T0 + 3 * MINUTE_MS, T0 + QUARTER_MS + MINUTE_MS, () => 1000);
    const rows = all(agg);
    // 100 Wh in 3 min gespeichert, dazu 12 min mit 1000 W
    expect(rows.quarters[0]?.ts).toBe(T0);
    expect(rows.quarters[0]?.energy).toBeCloseTo(300, 6);
    expect(rows.quarters[0]?.avg).toBeCloseTo(1200, 6);
    expect(rows.quarters[1]?.energy).toBeCloseTo(1000 / 60, 6);
    expect(rows.days[0]).toMatchObject({ exportWh: 7, cost: 2 });
    expect(rows.days[0]?.importWh).toBeCloseTo(5000 + 200 + 1000 / 60, 6);
    expect(rows.minutes.find((m) => m.ts === T0 + 3 * MINUTE_MS)).toMatchObject({ min: -50 });
    expect(rows.minutes.find((m) => m.ts === T0 + 4 * MINUTE_MS)).toMatchObject({ min: 1000 });
  });

  it("drain liefert abgeschlossene Zeilen nur einmal", () => {
    const agg = new Aggregator(() => BERLIN);
    feed(agg, "grid.power", T0, T0 + 3 * MINUTE_MS, () => 500);
    expect(agg.drain().minutes).toHaveLength(3);
    expect(agg.drain().minutes).toHaveLength(0);
    expect(agg.pending().minutes).toHaveLength(1);
  });
});

describe("Tagesgrenzen in Europe/Berlin", () => {
  it("Tag beginnt um Mitternacht Ortszeit, auch bei der Zeitumstellung", () => {
    // Sommerzeit: 29.03.2026 hat 23 h, Winterzeit: 25.10.2026 hat 25 h
    expect(startOfDay("2026-03-29", BERLIN)).toBe(Date.UTC(2026, 2, 28, 23));
    expect(startOfDay("2026-03-30", BERLIN)).toBe(Date.UTC(2026, 2, 29, 22));
    expect(startOfDay("2026-10-25", BERLIN)).toBe(Date.UTC(2026, 9, 24, 22));
    expect(startOfDay("2026-10-26", BERLIN)).toBe(Date.UTC(2026, 9, 25, 23));
    expect(dayOf(Date.UTC(2026, 2, 29, 22, 30), BERLIN)).toBe("2026-03-30");
    expect(dayOf(Date.UTC(2026, 9, 25, 22, 30), BERLIN)).toBe("2026-10-25");
    expect(endOfDay(Date.UTC(2026, 9, 25, 12), BERLIN)).toBe(Date.UTC(2026, 9, 25, 23));
    expect(hourOf(Date.UTC(2026, 5, 1, 10), BERLIN)).toBe("12");
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
  });

  it("Tagesenergie über die Umstellung: 23 h bzw. 25 h mit 1000 W", () => {
    const agg = new Aggregator(() => BERLIN);
    const spring = startOfDay("2026-03-29", BERLIN);
    const autumn = startOfDay("2026-10-25", BERLIN);
    feed(agg, "home.power", spring, startOfDay("2026-03-30", BERLIN), () => 1000, 60);
    feed(agg, "home.power", autumn, startOfDay("2026-10-26", BERLIN), () => 1000, 60);
    const days = all(agg).days;
    expect(days.find((d) => d.day === "2026-03-29")?.importWh).toBeCloseTo(23_000, 3);
    expect(days.find((d) => d.day === "2026-10-25")?.importWh).toBeCloseTo(25_000, 3);
  });

  it("teilt ein Segment an Mitternacht auf beide Tage", () => {
    const agg = new Aggregator(() => BERLIN);
    const midnight = startOfDay("2026-06-02", BERLIN);
    agg.add("grid.power", midnight - 30_000, 1200);
    agg.add("grid.power", midnight + 30_000, 1200);
    const days = all(agg).days;
    expect(days.find((d) => d.day === "2026-06-01")?.importWh).toBeCloseTo(10, 6);
    expect(days.find((d) => d.day === "2026-06-02")?.importWh).toBeCloseTo(10, 6);
  });
});
