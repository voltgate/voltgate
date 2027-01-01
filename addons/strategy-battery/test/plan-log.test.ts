import { createTestLogger } from "@voltgate/sdk/testing";
import type { ImageSlot, Logger } from "@voltgate/sdk/worker";
import { describe, expect, it } from "vitest";
import { planForecast, type ForecastInput, type ForecastPlan } from "../src/forecast-plan.js";
import type { Prepared } from "../src/forecast.js";
import { PlanLog } from "../src/plan-log.js";

const QUARTER = 900_000;
const H = 4 * QUARTER;
const T0 = Date.UTC(2027, 0, 1);
const NOW = T0 + 8.75 * H + 1617;

/** Preise mit knappen Unterschieden [ct], je Viertelstunde */
const priceAt = (i: number) => {
  const hour = i / 4;
  if (hour < 10) return i % 2 === 0 ? 14.93 : 14.88;
  if (hour >= 13 && hour < 14) return 15.0312;
  return hour >= 17 && hour < 21 ? 31.4567 : 26.0123;
};
const slots = (valueAt: (i: number) => number): ImageSlot[] =>
  Array.from({ length: 96 }, (_, i) => {
    const start = T0 + i * QUARTER;
    return { start, end: start + QUARTER, value: valueAt(i) };
  });

const INPUT: ForecastInput = {
  now: NOW,
  tariff: slots(priceAt),
  forecast: slots((i) => (i >= 36 && i < 44 ? 3000 : 0)),
  demandAt: () => 700,
  ...{ share: 1, capacityWh: 10_700, soc: 18.4, reserveSoc: 10, maxSoc: 90 },
  ...{ chargePowerW: 4000, saveForLater: false },
};

function ready(input: ForecastInput = INPUT): Prepared {
  const { capacityWh, soc } = input;
  return {
    ...{ ok: true, input, plan: planForecast(input), capacityWh, learned: null },
    energyWh: (soc / 100) * capacityWh,
    config: { maxSoc: 90, historyDays: 28, saveForLater: false },
  };
}

const lines = (all: string[], msg: string) => all.filter((line) => line.includes(`msg="${msg}"`));
const field = (line: string, name: string) =>
  new RegExp(` ${name}=("[^"]*"|\\S+)`).exec(line)?.[1].replaceAll('"', "");

/** Bereiche mit Netzladen aus dem Plan: Beginn und Ende */
function chargeBounds(plan: ForecastPlan): [number, number][] {
  const bounds: [number, number][] = [];
  for (const { start, end, chargeWh } of plan.quarters) {
    if (chargeWh <= 0) continue;
    const last = bounds.at(-1);
    if (last?.[1] === start) last[1] = end;
    else bounds.push([start, end]);
  }
  return bounds;
}

describe("PlanLog", () => {
  it("eine Zeile Plan und eine Zeile Eingaben je Viertelstunde, keine bei gleichem Plan", () => {
    const { logger, lines: all } = createTestLogger();
    const log = new PlanLog();
    log.write("hausbatterie", ready(), NOW, logger);
    log.write("hausbatterie", ready(), NOW + 10_000, logger);
    expect(all).toHaveLength(2);
    expect(all[0]).toContain("storage=hausbatterie now=2027-01-01T08:45:01.617Z soc=18.4");
    expect(all[0]).toContain("capacityWh=10700 reserveSoc=10 maxSoc=90 chargePowerW=4000");
    expect(all[0]).not.toContain("reason=");
    log.write("hausbatterie", ready(), NOW + QUARTER, logger);
    expect(all).toHaveLength(4);
  });

  it("nennt mehrere Bereiche mit Beginn, Dauer, Energie und Preis", () => {
    const { logger, lines: all } = createTestLogger();
    new PlanLog().write("s", ready(), NOW, logger);
    const charge = field(all[0], "charge") ?? "";
    expect(charge.split(",").length).toBeGreaterThan(1);
    for (const range of charge.split(","))
      expect(range).toMatch(/^2027-01-01T\d\d:\d\dZ\/\d+min\/\d+Wh\/\d+(\.\d+)?ct$/);
    expect(charge).toMatch(/^2027-01-01T08:45Z\//);
  });

  it("geänderter Bereich: neue Zeile Plan, aber keine neuen Eingaben", () => {
    const { logger, lines: all } = createTestLogger();
    const log = new PlanLog();
    log.write("s", ready(), NOW, logger);
    log.write("s", ready({ ...INPUT, soc: 80 }), NOW + 10_000, logger);
    expect(lines(all, "forecast plan")).toHaveLength(2);
    expect(lines(all, "forecast input")).toHaveLength(1);
  });

  it("ohne Laden und Halten steht der Grund, bei fehlender Eingabe deren Name", () => {
    const { logger, lines: all } = createTestLogger();
    const log = new PlanLog();
    log.write("s", ready({ ...INPUT, tariff: slots(() => 20) }), NOW, logger);
    expect(all[0]).toContain("reason=notWorth");
    expect(all[0]).not.toContain("charge=");
    const config = { maxSoc: 90, historyDays: 28, saveForLater: false };
    const missing: Prepared = { ok: false, config, missing: { key: "noSoc" } };
    log.write("s", missing, NOW + 1000, logger);
    log.write("s", missing, NOW + 2000, logger);
    expect(all).toHaveLength(3);
    expect(all[2]).toContain('msg="forecast plan" storage=s');
    expect(all[2]).toContain("reason=noSoc");
  });

  it("zwei Speicher getrennt; info schreibt nichts", () => {
    const { logger, lines: all } = createTestLogger();
    const log = new PlanLog();
    log.write("a", ready(), NOW, logger);
    log.write("b", ready(), NOW, logger);
    expect(all).toHaveLength(4);
    const quiet: Logger = { ...logger, debug: () => undefined };
    log.write("a", ready(), NOW, quiet);
    expect(all).toHaveLength(4);
  });

  it("aus den Zeilen nachgerechnet ergibt der Plan dieselben Ladebereiche", () => {
    const { logger, lines: all } = createTestLogger();
    const original = ready();
    new PlanLog().write("s", original, NOW, logger);
    const [plan] = lines(all, "forecast plan");
    const [input] = lines(all, "forecast input");
    const series = (name: string) => (field(input, name) ?? "").split(",");
    const [prices, pv, demand] = [series("price"), series("pvWh"), series("demandWh")];
    expect(new Set([prices.length, pv.length, demand.length]).size).toBe(1);
    const now = Date.parse(field(input, "now") ?? "");
    const first = Math.floor(now / QUARTER) * QUARTER;
    const bounds = prices.map((_, i) => {
      const start = i === 0 ? now : first + i * QUARTER;
      return { start, end: first + (i + 1) * QUARTER };
    });
    const watts = (wh: string[], i: number) =>
      (Number(wh[i]) * H) / (bounds[i].end - bounds[i].start);
    const number = (name: string) => Number(field(plan, name));
    const rebuilt = planForecast({
      now,
      tariff: bounds.map((b, i) => ({ ...b, value: Number(prices[i]) })),
      forecast: bounds.map((b, i) => ({ ...b, value: watts(pv, i) })),
      demandAt: (ts) => watts(demand, Math.floor((ts - first) / QUARTER)),
      ...{ share: 1, capacityWh: number("capacityWh"), soc: number("soc") },
      ...{ reserveSoc: number("reserveSoc"), maxSoc: number("maxSoc") },
      ...{ chargePowerW: number("chargePowerW"), saveForLater: false },
    });
    if (!original.ok) throw new Error("Plan fehlt");
    expect(chargeBounds(rebuilt)).toEqual(chargeBounds(original.plan));
  });
});
