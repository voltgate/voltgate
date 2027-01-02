import type { Period } from "@voltgate/sdk/schema";
import { describe, expect, it } from "vitest";
import type { DayRow, QuarterRow } from "../../src/history/aggregate.js";
import { energyReport, type EnergyRequest, type EnergySource } from "../../src/history/energy.js";

const QUARTER = 900_000;
/** 1. Juni 2029, 00:00 Uhr in Berlin */
const JUNE_1 = Date.UTC(2029, 4, 31, 22);

/** 7,70 ct von Anfang an, 7,00 ct ab Mitte Juni */
const RATES = [
  { from: null, price: 7.7 },
  { from: "2029-06-15", price: 7 },
];

const gridDay = (day: string, exportWh: number, cost: number | null = null): DayRow => ({
  ...{ day, key: "grid.power", importWh: 1000, exportWh, cost },
});
/** Laden der Batterie steht ebenfalls in `exportWh`, bringt aber keinen Erlös */
const batteryDay = (day: string): DayRow => ({
  ...{ day, key: "battery.power", importWh: 0, exportWh: 9000, cost: null },
});

function source(days: DayRow[], quarters: QuarterRow[] = []): EnergySource {
  return {
    days: (from, to) => days.filter((row) => row.day >= from && row.day <= to),
    quarters: (from, to) => quarters.filter((row) => row.ts >= from && row.ts < to),
  };
}

const DAYS = [
  gridDay("2029-05-31", 20_000, 0.5),
  gridDay("2029-06-14", 10_000, 0.3),
  batteryDay("2029-06-14"),
  gridDay("2029-06-15", 10_000, 0.2),
];

function report(period: Period, date: string, extra: Partial<EnergyRequest> = {}, days = DAYS) {
  const request = { period, date, timezone: "Europe/Berlin", currency: null, feedIn: RATES };
  return energyReport({ ...request, ...extra }, source(days));
}

describe("Erlös im Bericht", () => {
  it("Monat mit Satzwechsel: jeder Tag mit seinem Satz", () => {
    const { buckets, totals } = report("month", "2029-06-20");
    expect(buckets[13]).toMatchObject({ label: "2029-06-14", earnings: 0.77 });
    expect(buckets[14]).toMatchObject({ label: "2029-06-15", earnings: 0.7 });
    expect(buckets[15]).toMatchObject({ label: "2029-06-16", earnings: 0 });
    expect(totals.earnings).toBe(1.47);
  });

  it("Jahr: Summen je Monat und gesamt", () => {
    const { buckets, totals } = report("year", "2029-06-20");
    expect(buckets.map((bucket) => bucket.earnings)).toEqual([
      ...[0, 0, 0, 0, 1.54, 1.47],
      ...[0, 0, 0, 0, 0, 0],
    ]);
    expect(totals.earnings).toBe(3.01);
  });

  it("Woche und Tag", () => {
    expect(report("week", "2029-06-15").totals.earnings).toBe(1.47);
    expect(report("day", "2029-06-15").totals.earnings).toBe(0.7);
  });

  it("ohne Sätze überall null", () => {
    const { buckets, totals } = report("month", "2029-06-20", { feedIn: [] });
    expect(totals.earnings).toBeNull();
    expect(buckets.every((bucket) => bucket.earnings === null)).toBe(true);
  });

  it("ohne Einspeisung bzw. ohne Werte 0, auch bei Satz 0", () => {
    expect(report("month", "2029-07-01").totals.earnings).toBe(0);
    expect(report("day", "2029-06-15", {}, [gridDay("2029-06-15", 0)]).totals.earnings).toBe(0);
    const free = [{ from: null, price: 0 }];
    expect(report("month", "2029-06-20", { feedIn: free }).totals.earnings).toBe(0);
  });

  it("Stunden tragen wie bei den Kosten null, der Tag seinen Erlös", () => {
    const quarters = [{ ts: JUNE_1 + 48 * QUARTER, key: "grid.power", energy: -2000 }];
    const { buckets, totals } = energyReport(
      {
        ...{ period: "day", date: "2029-06-01", timezone: "Europe/Berlin" },
        ...{ currency: "EUR", feedIn: RATES },
      },
      source([gridDay("2029-06-01", 2000)], quarters as QuarterRow[]),
    );
    expect(buckets[12]).toMatchObject({ gridExport: 2000, cost: null, earnings: null });
    expect(buckets.every((bucket) => bucket.earnings === null)).toBe(true);
    expect(totals.earnings).toBe(0.154);
  });

  it("rundet auf vier Stellen", () => {
    const rates = [{ from: null, price: 7.777 }];
    const days = [gridDay("2029-06-15", 1234.5)];
    expect(report("day", "2029-06-15", { feedIn: rates }, days).totals.earnings).toBe(0.096);
  });

  it("Kosten und Energie bleiben unverändert", () => {
    const strip = ({ totals, buckets, ...rest }: ReturnType<typeof report>) => ({
      ...rest,
      totals: { ...totals, earnings: null },
      buckets: buckets.map((bucket) => ({ ...bucket, earnings: null })),
    });
    const withRates = report("month", "2029-06-20");
    expect(withRates.totals.cost).toBe(0.5);
    expect(strip(withRates)).toEqual(report("month", "2029-06-20", { feedIn: [] }));
  });
});
