import type { ImageSlot } from "@voltgate/sdk/worker";
import { describe, expect, it } from "vitest";
import { planForecast, type ForecastInput, type ForecastPlan } from "../src/forecast-plan.js";

const H = 3_600_000;
const MIN = 60_000;
const T0 = Date.UTC(2026, 0, 12);

const at = (hour: number, minute = 0) => T0 + hour * H + minute * MIN;

/** Stundenwerte über 24 h aus Bereichen `[von, bis, wert]`, sonst `rest` */
function hourly(ranges: [number, number, number][], rest = 0, hours = 24): ImageSlot[] {
  return Array.from({ length: hours }, (_, i) => ({
    start: at(i),
    end: at(i + 1),
    value: ranges.find(([from, to]) => from <= i && i < to)?.[2] ?? rest,
  }));
}

/** Bedarf [W] nach Stunden-Bereichen */
function demand(ranges: [number, number, number][]): (ts: number) => number {
  return (ts) => {
    const hour = Math.floor((ts - T0) / H) % 24;
    return ranges.find(([from, to]) => from <= hour && hour < to)?.[2] ?? 0;
  };
}

function plan(input: Partial<ForecastInput>): ForecastPlan {
  return planForecast({
    ...{ now: T0, tariff: hourly([], 30), forecast: hourly([]), demandAt: () => 0 },
    ...{ share: 1, capacityWh: 10_000, soc: 10, reserveSoc: 10, maxSoc: 90 },
    chargePowerW: 3000,
    ...input,
  });
}

/** Stunden (ab T0) der Viertelstunden mit Netzladen */
const chargeHours = (result: ForecastPlan) =>
  result.quarters.filter((q) => q.chargeWh > 0).map((q) => (q.start - T0) / H);

/** Abend teuer (17–22 Uhr 40 ct), Nacht günstig (0–6 Uhr 10 ct), sonst 25 ct */
const TARIFF = hourly(
  [
    [0, 6, 10],
    [17, 22, 40],
    [22, 24, 30],
  ],
  25,
);

describe("planForecast", () => {
  it("kein Netzladen, wenn PV und Speicher den Bedarf decken", () => {
    const result = plan({ tariff: TARIFF, soc: 80, demandAt: () => 200 });
    expect(result.stats).toMatchObject({ storedWh: 0, targetSoc: null, reason: "covered" });
    expect(result.stats.demandWh).toBeCloseTo(4800, 6);
  });

  it("lädt in der günstigen Nacht für den Abendbedarf, höchstens bis maxSoc und mit der Ladeleistung", () => {
    const result = plan({ tariff: TARIFF, demandAt: demand([[17, 22, 2000]]) });
    expect(chargeHours(result).every((hour) => hour < 6)).toBe(true);
    expect(result.stats.storedWh).toBeCloseTo(8000, 6);
    expect(result.stats.gridWh).toBeCloseTo(8000 / 0.85, 6);
    expect(result.stats.targetSoc).toBeCloseTo(90, 6);
    const perQuarter = 3000 * 0.25 * 0.85;
    expect(Math.max(...result.quarters.map((q) => q.chargeWh))).toBeCloseTo(perQuarter, 6);
    // Gleicher Preis: die späteren Viertelstunden zuerst
    expect(chargeHours(result).at(-1)).toBe(5.75);
    expect(result.stats.reason).toBeNull();
  });

  it("kein Netzladen bei zu kleinem Preisabstand (Wirkungsgrad 85 % und 1 ct)", () => {
    const tariff = (evening: number) =>
      hourly(
        [
          [0, 6, 30],
          [17, 22, evening],
        ],
        50,
      );
    const demandAt = demand([[17, 22, 2000]]);
    // 30 ct / 0,85 + 1 ct = 36,3 ct: bei 35 ct lohnt es sich nicht, bei 37 ct schon
    expect(plan({ tariff: tariff(35), demandAt }).stats).toMatchObject({
      storedWh: 0,
      reason: "notWorth",
    });
    expect(plan({ tariff: tariff(37), demandAt }).stats.storedWh).toBeGreaterThan(0);
  });

  it("Speicher schon bis „höchstens bis“ voll: Grund full", () => {
    const result = plan({ tariff: TARIFF, soc: 90, demandAt: demand([[17, 22, 3000]]) });
    expect(result.stats).toMatchObject({ storedWh: 0, reason: "full" });
  });

  it("lädt nicht mehr, als bis zum PV-Überschuss Platz bleibt", () => {
    // 5 kWh im Speicher, PV lädt 4 kWh bis 12 Uhr, Abend braucht 10 kWh: nur 1 kWh aus dem Netz
    const result = plan({
      tariff: TARIFF,
      soc: 50,
      forecast: hourly([[9, 13, 1000]]),
      demandAt: demand([[17, 21, 2500]]),
    });
    expect(result.stats.storedWh).toBeCloseTo(1000, 6);
    expect(Math.max(...result.energy)).toBeCloseTo(10_000, 6);
  });

  it("Fenster: Energie aus der Nacht ginge in die offene Morgenlücke, also Laden erst danach", () => {
    // Morgenlücke zu 12 ct lohnt sich aus der Nacht nicht (10 / 0,85 + 1 > 12)
    const tariff = hourly(
      [
        [0, 6, 10],
        [6, 8, 12],
        [8, 18, 20],
        [18, 20, 40],
      ],
      50,
    );
    const result = plan({
      tariff,
      demandAt: demand([
        [6, 8, 2000],
        [18, 20, 2000],
      ]),
    });
    expect(chargeHours(result).every((hour) => hour >= 8 && hour < 18)).toBe(true);
    expect(result.stats.storedWh).toBeCloseTo(4000, 6);
  });

  it("lohnt sich die Morgenlücke, lädt die Nacht für Morgen und Abend", () => {
    const tariff = hourly(
      [
        [0, 6, 10],
        [6, 8, 20],
        [8, 18, 30],
        [18, 20, 40],
      ],
      50,
    );
    const result = plan({
      tariff,
      demandAt: demand([
        [6, 8, 2000],
        [18, 20, 2000],
      ]),
    });
    expect(chargeHours(result).every((hour) => hour < 6)).toBe(true);
    expect(result.stats.storedWh).toBeCloseTo(8000, 6);
  });

  it("Reserve ist die Untergrenze; darunter entlädt der Speicher nicht", () => {
    const flat = hourly([], 30);
    const above = plan({ tariff: flat, soc: 20, demandAt: () => 400 });
    expect(above.energy.at(-1)).toBeCloseTo(1000, 6);
    const below = plan({ tariff: flat, soc: 5, demandAt: () => 400 });
    expect(below.energy.every((e) => Math.abs(e - 500) < 1e-6)).toBe(true);
  });

  it("Start unter der Reserve: Netzladen hebt erst auf die Reserve, dann deckt es die Lücke", () => {
    const result = plan({ tariff: TARIFF, soc: 5, demandAt: demand([[17, 22, 400]]) });
    expect(result.stats.storedWh).toBeCloseTo(500 + 2000, 6);
  });

  it("Horizont endet mit dem Tarif bzw. der Prognose", () => {
    expect(plan({ tariff: hourly([], 30, 12) }).quarters.at(-1)?.end).toBe(at(12));
    expect(plan({ forecast: hourly([], 0, 6) }).quarters.at(-1)?.end).toBe(at(6));
    expect(
      plan({ tariff: hourly([], 30, 48), forecast: hourly([], 0, 48) }).quarters.at(-1)?.end,
    ).toBe(at(24));
  });

  it("angeschnittene erste Viertelstunde: Bedarf und Ladeleistung anteilig", () => {
    const result = plan({ now: at(0, 5), demandAt: () => 600 });
    const first = result.quarters[0];
    expect(first).toMatchObject({ start: at(0, 5), end: at(0, 15) });
    expect(first.demandWh).toBeCloseTo(100, 6);
    expect(first.maxStoreWh).toBeCloseTo((3000 * 0.85) / 6, 6);
  });

  it("Anteil 0,5 halbiert Bedarf und PV", () => {
    const input = { demandAt: () => 1000, forecast: hourly([[10, 14, 2000]]) };
    const full = plan(input).stats;
    const half = plan({ ...input, share: 0.5 }).stats;
    expect(half.demandWh).toBeCloseTo(full.demandWh / 2, 6);
    expect(half.pvWh).toBeCloseTo(full.pvWh / 2, 6);
  });

  it("endet bei unerfüllbaren Lücken", () => {
    // Nur eine günstige Viertelstunde mit wenig Leistung, große Lücken danach
    const tariff = hourly([[0, 1, 5]], 60);
    const result = plan({ tariff, chargePowerW: 100, demandAt: () => 5000 });
    expect(result.assignments.length).toBeLessThanOrEqual(4 * result.quarters.length);
    expect(chargeHours(result).every((hour) => hour < 1)).toBe(true);
  });
});

describe("planForecast: Für teure Stunden aufheben", () => {
  /** Nachmittag 12–17 Uhr günstig, Abend 17–22 Uhr 40 ct, sonst 45 ct */
  const tariff = (afternoon: number) =>
    hourly(
      [
        [12, 17, afternoon],
        [17, 22, 40],
      ],
      45,
    );
  const input = {
    soc: 50,
    saveForLater: true,
    demandAt: demand([[12, 22, 1000]]),
  };
  const holdHours = (result: ForecastPlan) =>
    result.quarters.filter((q) => q.hold && q.chargeWh === 0).map((q) => (q.start - T0) / H);

  it("hält am günstigen Nachmittag statt zu entladen, wenn der Abend teurer ist", () => {
    // 35 ct / 0,85 + 1 ct liegt über 40 ct: Laden lohnt nicht, Halten (35 + 1 ct) schon
    const result = plan({ ...input, tariff: tariff(35) });
    expect(holdHours(result).length).toBeGreaterThan(0);
    expect(holdHours(result).every((hour) => hour >= 12 && hour < 17)).toBe(true);
    // Der Speicher hält den ganzen Nachmittag und trägt seine nutzbare Energie (4 kWh) in den Abend
    expect(result.energy[17 * 4]).toBeCloseTo(5000, 6);
    expect(result.stats).toMatchObject({ storedWh: 0, reason: null, holdMs: 20 * 15 * 60_000 });
  });

  it("kein Halten bei 1 ct Preisabstand oder weniger", () => {
    const result = plan({ ...input, tariff: tariff(39) });
    expect(result.stats.holdMs).toBe(0);
  });

  it("Halten vor Laden, wenn beides möglich ist (kein Verlust)", () => {
    const result = plan({ ...input, tariff: tariff(20) });
    expect(result.assignments[0]?.kind).toBe("hold");
    expect(holdHours(result).length).toBeGreaterThan(0);
  });

  it("kein Halten, wenn die PV den Speicher danach ohnehin füllt", () => {
    // Morgens günstig, PV füllt den Speicher bis 15 Uhr, Abend braucht mehr als er fasst
    const result = plan({
      ...input,
      tariff: hourly(
        [
          [6, 9, 20],
          [18, 22, 40],
        ],
        30,
      ),
      forecast: hourly([[10, 15, 3000]]),
      demandAt: demand([
        [6, 9, 1000],
        [18, 22, 3000],
      ]),
    });
    expect(holdHours(result)).toEqual([]);
  });

  it("saveForLater aus: nie Halten", () => {
    const result = plan({ ...input, tariff: tariff(35), saveForLater: false });
    expect(result.stats.holdMs).toBe(0);
    expect(result.assignments).toEqual([]);
  });
});
