import type { AssetOutlook, OutlookStrategy } from "@voltgate/sdk/schema";
import { describe, expect, it } from "vitest";
import {
  costText,
  deadlineOf,
  effectText,
  quarterBars,
  hoursText,
  rangesOf,
  statsOf,
  ageText,
  statTexts,
  vehicleText,
} from "../src/pages/devices/outlook-model.js";

const TZ = "Europe/Berlin";
const H = 3_600_000;
/** 2026-01-10 00:00 Europe/Berlin */
const DAY = Date.parse("2026-01-10T00:00:00+01:00");
const at = (hours: number) => DAY + hours * H;

function strategy(key: string, slots: OutlookStrategy["slots"]): OutlookStrategy {
  const [addon = "", id = ""] = key.split("/");
  return { key, addon, id, name: `${addon}.name`, state: "ok", slots, note: null };
}

function outlook(strategies: OutlookStrategy[], extra: Partial<AssetOutlook> = {}): AssetOutlook {
  return {
    ...{ asset: "wallbox", function: "consumer", from: at(0), to: at(24), switching: "allowed" },
    ...{ mode: "smart", manual: null, reason: null, threshold: null, battery: null },
    ...{ strategies, prices: null, pv: null, power: 2000 },
    ...extra,
  };
}

const t = (key: string, params?: Record<string, string | number>) =>
  params ? `${key.split(".").at(-1)}(${Object.values(params).join("|")})` : key.split(".").at(-1)!;

describe("rangesOf", () => {
  it("legt aneinanderstoßende Zeiträume zusammen, auch über Mitternacht", () => {
    const slots = [
      { start: at(23), end: at(24) },
      { start: at(3), end: at(3.5) },
      { start: at(3.5), end: at(4.75) },
      { start: at(24), end: at(24.5) },
    ];
    expect(rangesOf(slots, TZ)).toEqual(["03:00–04:45", "23:00–00:30"]);
  });
});

describe("statsOf", () => {
  const prices = {
    slots: [
      { start: at(3), end: at(4), value: 20 },
      { start: at(4), end: at(5), value: 10 },
    ],
    currency: "EUR",
  };

  it("Dauer, Energie aus min-power, Ø Preis nach Energie und Kosten", () => {
    const plan = strategy("strategy-plan/plan", [
      { start: at(3), end: at(4.5), kind: "min-power", value: 4000 },
    ]);
    const stats = statsOf(outlook([plan], { prices }), TZ);
    expect(stats).toEqual({
      ranges: ["03:00–04:30"],
      durationMs: 1.5 * H,
      energyWh: 6000,
      avgPrice: (4000 * 20 + 2000 * 10) / 6000,
      cost: (4000 * 20 + 2000 * 10) / 100_000,
      currency: "EUR",
      verb: "charge",
    });
  });

  it("Überlappung: die vorderste Strategie führt, nur eine Strategie mit key", () => {
    const plan = strategy("strategy-plan/plan", [
      { start: at(3), end: at(4), kind: "min-power", value: 4000 },
    ]);
    const tariff = strategy("strategy-tariff/tariff", [
      { start: at(3.5), end: at(5), kind: "min-power", value: 1000 },
    ]);
    const both = statsOf(outlook([plan, tariff]), TZ);
    expect(both).toMatchObject({ ranges: ["03:00–05:00"], energyWh: 4000 + 1000 });
    const only = statsOf(outlook([plan, tariff]), TZ, "strategy-tariff/tariff");
    expect(only).toMatchObject({ ranges: ["03:30–05:00"], energyWh: 1500, verb: "charge" });
  });

  it("ohne Leistung keine Energie und Kosten, Ø Preis nach Zeit; ohne Preis kein Ø", () => {
    const run = strategy("strategy-tariff/tariff", [
      { start: at(3.5), end: at(5.5), kind: "force-on" },
    ]);
    const stats = statsOf(outlook([run], { prices, power: null }), TZ);
    expect(stats).toMatchObject({ verb: "run", energyWh: null, cost: null, avgPrice: 40 / 3 });
    const unpriced = statsOf(outlook([run]), TZ);
    expect(unpriced).toMatchObject({ energyWh: 4000, avgPrice: null, cost: null });
    // Viertelstunden ohne Preis: Ø über die bekannten, aber keine Kosten
    const partly = statsOf(outlook([run], { prices }), TZ);
    expect(partly).toMatchObject({ avgPrice: 40 / 3, cost: null });
  });

  it("nur laufende Slots zählen; leer ohne Zeiten", () => {
    const battery = strategy("strategy-battery/battery", [
      { start: at(1), end: at(2), kind: "battery-mode", value: "hold" },
      { start: at(2), end: at(3), kind: "battery-mode", value: "charge" },
      { start: at(3), end: at(4), kind: "force-off" },
    ]);
    expect(statsOf(outlook([battery], { power: null }), TZ)).toMatchObject({
      ranges: ["02:00–03:00"],
      durationMs: H,
    });
    expect(statsOf(outlook([]), TZ)).toMatchObject({ verb: null, durationMs: 0, energyWh: null });
  });
});

const PRICES_18 = { slots: [{ start: at(0), end: at(24), value: 18 }], currency: "EUR" };

describe("Texte", () => {
  it("Wirkungszeile, Dauer und Kosten", () => {
    const plan = strategy("strategy-plan/plan", [
      { start: at(3), end: at(4.75), kind: "min-power", value: 4000 },
    ]);
    const stats = statsOf(outlook([plan], { prices: { slots: [], currency: "EUR" } }), TZ);
    expect(effectText(stats, t, "de")).toBe("charge(03:00–04:45) · duration(1:45) · energy(7)");
    expect(effectText(statsOf(outlook([]), TZ), t, "de")).toBe("none");
    expect(hoursText(1.75 * H)).toBe("1:45");
    expect(costText(1.3245, "EUR", "de")).toBe("1,32\u00a0€");
    expect(costText(1.3, null, "de")).toBe("1,30");
    const priced = statsOf(outlook([plan], { prices: PRICES_18 }), TZ);
    expect(statTexts(priced, "de")).toEqual([
      ["stats.charge", "03:00–04:45"],
      ["stats.duration", "1:45 h"],
      ["stats.energy", "7 kWh"],
      ["stats.price", "18 ct"],
      ["stats.cost", "1,26\u00a0€"],
    ]);
    expect(statTexts(statsOf(outlook([]), TZ), "de").slice(0, 2)).toEqual([
      ["stats.planned", "–"],
      ["stats.duration", "0:00 h"],
    ]);
    expect(statTexts(statsOf(outlook([plan], { power: null }), TZ), "de").slice(2)).toEqual([
      ["stats.energy", "7 kWh"],
      ["stats.price", "–"],
      ["stats.cost", "–"],
    ]);
  });
});

describe("quarterBars", () => {
  const KEYS = ["strategy-plan/plan", "strategy-tariff/tariff"];
  const tariff = strategy("strategy-tariff/tariff", [
    { start: at(2), end: at(3), kind: "force-on" },
  ]);
  const plan = strategy("strategy-plan/plan", [
    { start: at(2.5), end: at(4), kind: "min-power", value: 4000 },
  ]);

  it("96 Viertelstunden ab der laufenden, Führung nach Reihenfolge, Preis und PV", () => {
    const now = outlook([plan, tariff], {
      from: at(0) + 7 * 60_000,
      prices: { slots: [{ start: at(0), end: at(24), value: 12 }], currency: "EUR" },
      pv: { slots: [{ start: at(2), end: at(3), value: 1500 }] },
    });
    const bars = quarterBars(now, null, KEYS, TZ);
    expect(bars).toHaveLength(96);
    expect(bars[0]).toEqual({
      ...{ start: at(0), time: "00:00", owner: null, price: 12, pv: null, saved: false },
    });
    expect(bars.slice(8, 16).map((bar) => bar.owner)).toEqual([1, 1, 0, 0, 0, 0, 0, 0]);
    expect(bars[8].pv).toBe(1500);
  });

  it("angebrochene erste Viertelstunde: Preis und PV ab jetzt, wie der Core sie schneidet", () => {
    const from = at(12) + 7 * 60_000;
    const now = outlook([], {
      from,
      to: from + 24 * H,
      prices: { slots: [{ start: from, end: at(13), value: 20 }], currency: "EUR" },
      pv: { slots: [{ start: from, end: at(13), value: 900 }] },
    });
    const [first, second] = quarterBars(now, null, KEYS, TZ);
    expect(first).toMatchObject({ start: at(12), time: "12:00", price: 20, pv: 900 });
    expect(second).toMatchObject({ start: at(12.25), price: 20, pv: 900 });
  });

  it("Farbe bleibt, wenn eine Strategie im Entwurf fehlt; gespeicherter Stand je Viertelstunde", () => {
    const draft = outlook([tariff]);
    const saved = outlook([plan]);
    const bars = quarterBars(draft, saved, KEYS, TZ);
    expect(bars[8].owner).toBe(1);
    expect(bars.filter((bar) => bar.saved).map((bar) => bar.time)).toEqual([
      ...["02:30", "02:45", "03:00", "03:15", "03:30", "03:45"],
    ]);
  });

  it("Deadline: erste in der Reihenfolge innerhalb der 24 h", () => {
    const late = { ...plan, deadline: at(30) };
    const soon = { ...tariff, deadline: at(7) };
    expect(deadlineOf(outlook([late, soon]))).toBe(at(7));
    expect(deadlineOf(outlook([plan]))).toBeNull();
  });
});

describe("vehicleText", () => {
  it("Text je Zustand der Wallbox, unbekannt ohne Text", () => {
    const keys = ["idle", "connected", "charging", "complete", "error"].map((each) =>
      vehicleText(each, (key) => key),
    );
    expect(keys).toEqual([
      ...["shell.devices.vehicle.idle", "shell.devices.vehicle.connected"],
      ...["shell.devices.vehicle.charging", "shell.devices.vehicle.complete"],
      "shell.devices.vehicle.error",
    ]);
    expect(vehicleText("weird", (key) => key)).toBeNull();
    expect(vehicleText(undefined, (key) => key)).toBeNull();
  });
});

describe("ageText", () => {
  it("Sekunden, Minuten, Stunden", () => {
    expect(ageText(2_400, t)).toBe("age(2 s)");
    expect(ageText(-5, t)).toBe("age(0 s)");
    expect(ageText(185_000, t)).toBe("age(3 min)");
    expect(ageText(2 * H, t)).toBe("age(2 h)");
  });
});
