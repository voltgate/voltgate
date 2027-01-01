import type { ImageSlot } from "@voltgate/sdk/worker";
import { describe, expect, it } from "vitest";
import {
  chargePeak,
  GRID_EFFICIENCY,
  planForecast,
  servedGaps,
  type ForecastInput,
  type ForecastPlan,
} from "../src/forecast-plan.js";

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

/** Der Plan rechnet in Stufen, daher auf 1 % der Kapazität von 10 kWh genau */
const expectWh = (actual: number, expected: number) =>
  expect(Math.abs(actual - expected)).toBeLessThanOrEqual(100);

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
    expectWh(result.stats.storedWh, 1000);
    expectWh(Math.max(...result.energy), 10_000);
  });

  it("lädt nachts für den Abend, auch wenn sich die Morgenlücke davor allein nicht lohnt", () => {
    // Morgenlücke zu 12 ct lohnt sich aus der Nacht nicht (10 / 0,85 + 1 > 12), der Abend zu 40 ct
    // schon. Der Verlust am Morgen ist kleiner als der Aufpreis, erst ab 8 Uhr zu 20 ct zu laden.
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
    expect(chargeHours(result).every((hour) => hour < 8)).toBe(true);
    expectWh(result.energy[18 * 4], 5000);
    expectWh(result.energy[20 * 4], 1000);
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
    expectWh(result.stats.storedWh, 500 + 2000);
  });

  it("Horizont endet mit dem Tarif bzw. der Prognose", () => {
    expect(plan({ tariff: hourly([], 30, 12) }).quarters.at(-1)?.end).toBe(at(12));
    expect(plan({ forecast: hourly([], 0, 6) }).quarters.at(-1)?.end).toBe(at(6));
    // Reichen beide weiter, plant er über 24 h hinaus, aber höchstens 48 h
    const both = (hours: number) =>
      plan({ tariff: hourly([], 30, hours), forecast: hourly([], 0, hours) }).quarters.at(-1)?.end;
    expect(both(35)).toBe(at(35));
    expect(both(72)).toBe(at(48));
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
    expect(chargeHours(result)).toEqual([0, 0.25, 0.5, 0.75]);
  });

  it("negative Preise: lädt nur für den Bedarf, nicht darüber hinaus", () => {
    const tariff = hourly([[0, 6, -5]], 30);
    expect(plan({ tariff }).stats).toMatchObject({ storedWh: 0, reason: "covered" });
    const result = plan({ tariff, demandAt: demand([[17, 19, 1000]]) });
    expectWh(result.stats.storedWh, 2000);
    expect(chargeHours(result).every((hour) => hour < 6)).toBe(true);
  });

  it("Viertelstunden ohne Preis: weder Laden noch Halten", () => {
    const tariff = TARIFF.filter((slot) => slot.start < at(2) || slot.start >= at(6));
    const result = plan({ tariff, saveForLater: true, demandAt: () => 500 });
    const unpriced = result.quarters.filter((q) => q.price === null);
    expect(unpriced).toHaveLength(16);
    expect(unpriced.every((q) => q.chargeWh === 0 && !q.hold)).toBe(true);
  });
});

describe("planForecast: Ladeleistung für PV und Netz zusammen", () => {
  /** Günstig von 9 bis 11 Uhr, abends teuer; 4 kW Ladeleistung */
  const tariff = hourly(
    [
      [9, 11, 15],
      [17, 22, 40],
    ],
    30,
  );
  const sunny = (watts: number) => hourly([[9, 11, watts]]);
  const evening = demand([
    [9, 11, 500],
    [17, 22, 2000],
  ]);
  const scene = { now: at(9), tariff, soc: 10, chargePowerW: 4000, demandAt: evening };
  /** Zuwachs im Speicher je Viertelstunde mit Netzladen [Wh] */
  const gains = (result: ForecastPlan) =>
    result.quarters.flatMap((q, i) =>
      q.chargeWh > 0 ? [result.energy[i + 1] - result.energy[i]] : [],
    );

  it("3 kW PV und 500 W Bedarf: höchstens 1000 Wh je Viertelstunde", () => {
    const result = plan({ ...scene, forecast: sunny(3000) });
    expect(gains(result).length).toBeGreaterThan(0);
    expect(Math.max(...gains(result))).toBeLessThanOrEqual(1000);
    // Netz liefert höchstens den Rest neben 2500 W Überschuss
    expect(result.quarters[0].maxStoreWh).toBeCloseTo((1000 - 625) * 0.85, 6);
  });

  it("7 kW PV: kein Netzladen daneben, die PV lädt ungekürzt", () => {
    const result = plan({ ...scene, capacityWh: 30_000, forecast: sunny(7000) });
    expect(chargeHours(result).every((hour) => hour >= 11)).toBe(true);
    expect(result.energy[1] - result.energy[0]).toBeCloseTo(6500 / 4, 6);
  });

  it("Bedarf über der PV: volle Ladeleistung aus dem Netz", () => {
    const result = plan({ ...scene, forecast: sunny(300) });
    expect(result.quarters[0].maxStoreWh).toBeCloseTo(850, 6);
  });

  it("angeschnittene erste Viertelstunde und Anteil 0,5: Überschuss anteilig", () => {
    const late = plan({ ...scene, now: at(9, 10), forecast: sunny(3000) });
    expect(late.quarters[0].maxStoreWh).toBeCloseTo(((4000 - 2500) / 12) * 0.85, 6);
    const half = plan({ ...scene, share: 0.5, forecast: sunny(3000) });
    expect(half.quarters[0].maxStoreWh).toBeCloseTo(((4000 - 1250) / 4) * 0.85, 6);
  });

  it("chargePeak: Ladestand am Ende des Ladens, mit PV und höchstens die Kapazität", () => {
    const grid = plan({ ...scene, now: at(9), tariff: hourly([[9, 10, 5]], 60), forecast: [] });
    expect(chargePeak(grid)).toBe(1000);
    const night = plan({ ...scene, tariff: hourly([[9, 10, 5]], 60), demandAt: evening });
    expect(chargePeak(night)).toBeCloseTo(1000 + 850, 0);
    const cheapNow = hourly([[9, 10, 5]], 60);
    const withPv = plan({ ...scene, tariff: cheapNow, forecast: sunny(3000) });
    expect(chargePeak(withPv)).toBeCloseTo(1000 + 625 + 318.75, 0);
    const full = plan({ ...scene, soc: 99, maxSoc: 100, forecast: sunny(7000) });
    expect(chargePeak(full)).toBeLessThanOrEqual(10_000);
  });
});

describe("planForecast: leerer Speicher im Winter", () => {
  /** Preis steigt von 15 ct (0–12 Uhr) in kleinen Schritten auf 35 ct (18–21 Uhr) */
  const price = (hour: number) => {
    if (hour < 12) return 15;
    if (hour < 18) return 15 + ((hour - 12) * 20) / 6;
    return hour < 21 ? 35 : 30;
  };
  const tariff = Array.from({ length: 96 }, (_, i) => ({
    start: at(0, i * 15),
    end: at(0, (i + 1) * 15),
    value: price(i / 4),
  }));
  const input = { tariff, soc: 7, capacityWh: 14_000, chargePowerW: 4000, demandAt: () => 600 };

  /** Netzbezug samt Netzladen [ct] */
  const costOf = (result: ForecastPlan) =>
    result.quarters.reduce((total, q, i) => {
      const fromBattery = result.energy[i] + q.chargeWh - result.energy[i + 1];
      const wh = q.demandWh - fromBattery + q.chargeWh / GRID_EFFICIENCY;
      return total + (wh * (q.price ?? 0)) / 1000;
    }, 0);

  it("lädt am günstigen Vormittag, obwohl jede Viertelstunde eine offene Lücke hat", () => {
    const result = plan(input);
    expect(result.stats.reason).toBeNull();
    expect(chargeHours(result).length).toBeGreaterThan(0);
    expect(chargeHours(result).every((hour) => hour < 13)).toBe(true);
    // Von 14 bis 24 Uhr trägt der Speicher das Haus
    expectWh(result.energy[14 * 4] - result.energy[96], 6000);
    // Ohne Netzladen: 14,4 kWh direkt aus dem Netz
    const direct = tariff.reduce((total, slot) => total + slot.value * 0.15, 0);
    expect(costOf(result)).toBeLessThan(direct * 0.9);
  });

  it("erst teuer, dann günstig: heute lohnt sich nichts", () => {
    const falling = tariff.map((slot, i) => ({ ...slot, value: tariff[95 - i].value }));
    const late = plan({ ...input, now: at(6), tariff: falling });
    expect(late.stats).toMatchObject({ storedWh: 0, reason: "notWorth" });
  });

  it("sieht teure Stunden nach mehr als 24 h und lädt schon jetzt dafür", () => {
    // Jetzt 12 Uhr und bis 14 Uhr 10 ct, danach 30 ct, morgen ab 14 Uhr 50 ct; Bedarf erst dann
    const long = Array.from({ length: 48 }, (_, i) => ({
      start: at(i),
      end: at(i + 1),
      value: i < 14 ? 10 : i < 38 ? 30 : 50,
    }));
    const demandAt = (ts: number) => (ts >= at(38) && ts < at(42) ? 1000 : 0);
    const scene = { now: at(12), soc: 10, demandAt, forecast: hourly([], 0, 48) };
    const result = plan({ ...scene, tariff: long });
    expect(chargeHours(result).every((hour) => hour >= 12 && hour < 14)).toBe(true);
    expectWh(result.stats.storedWh, 4000);
    expect(plan({ ...scene, tariff: long.slice(0, 36) }).stats.reason).toBe("covered");
  });

  it("Kennzahlen zählen nur die nächsten 24 h", () => {
    const { stats, quarters } = plan({
      ...{ tariff: hourly([], 30, 48), forecast: hourly([], 0, 48), demandAt: () => 1000 },
    });
    expect(quarters).toHaveLength(192);
    expect(stats.demandWh).toBeCloseTo(24_000, 6);
  });
});

describe("servedGaps", () => {
  it("nennt die Lücken, die das Netzladen deckt, bis zum nächsten Netzladen", () => {
    const tariff = [0, 24].flatMap((shift) =>
      TARIFF.map(({ start, end, value }) => ({
        start: start + shift * H,
        end: end + shift * H,
        value,
      })),
    );
    const input = { tariff, forecast: hourly([], 0, 48), demandAt: demand([[17, 20, 1000]]) };
    const gaps = servedGaps(plan(input), "charge");
    expect(gaps[0]).toMatchObject({ start: at(17), price: 40 });
    expect(gaps.at(-1)?.end).toBe(at(20));
    expectWh(
      gaps.reduce((sum, gap) => sum + gap.wh, 0),
      3000,
    );
  });

  it("ohne Netzladen bzw. Halten leer", () => {
    const result = plan({ demandAt: () => 500 });
    expect(servedGaps(result, "charge")).toEqual([]);
    expect(servedGaps(result, "hold")).toEqual([]);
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
    // 4 kWh gehalten, für 5 kWh Bedarf am Abend fehlt nur 1 kWh aus dem Netz
    expect(holdHours(result).length).toBeGreaterThan(0);
    expectWh(result.stats.storedWh, 1000);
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
    expect(result.stats.storedWh).toBe(0);
  });
});
