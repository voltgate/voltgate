import type { LiveNode, SiteLive } from "@voltgate/sdk/schema";
import { describe, expect, it } from "vitest";
import { mergeDatapoints } from "@voltgate/sdk/view";
import { forecastSeries, priceSeries } from "../src/datapoints.js";
import { kpisOf, type KpiInput } from "../src/kpis.js";

const FORMAT = {
  power: (w: number) => `${w} W`,
  energy: (wh: number) => `${wh} Wh`,
  price: (ct: number) => `${ct} ct`,
  feedIn: (ct: number) => `${ct} ct Vergütung`,
};
const H = 3_600_000;
/** 2026-04-18 12:00 in Berlin (UTC+2) */
const NOON = Date.UTC(2026, 3, 18, 10);

function node(id: string, type: LiveNode["type"], power: number | null, extra = {}): LiveNode {
  return { id, type, name: id, parent: "netz", power, quality: "good", ...extra };
}

function input(nodes: LiveNode[], extra: Partial<KpiInput> = {}): KpiInput {
  const grid = { ...node("netz", "grid", 0), parent: null };
  const all = nodes.some((each) => each.type === "grid") ? nodes : [grid, ...nodes];
  const live: SiteLive = { ts: NOON, home: null, nodes: all };
  return { live, forecasts: [], prices: null, feedIn: [], timezone: "Europe/Berlin", ...extra };
}

function byId(kpis: ReturnType<typeof kpisOf>) {
  return Object.fromEntries(kpis.map((kpi) => [kpi.id, kpi]));
}

describe("kpisOf", () => {
  it("Einspeisung mit Vergütung statt Tarif, PV aus mehreren Erzeugern, Batterie lädt", () => {
    const kpis = byId(
      kpisOf(
        input(
          [
            { ...node("netz", "grid", -400), parent: null },
            node("dach", "producer", 4000),
            node("carport", "producer", 2700),
            node("akku", "storage", -1200, { soc: 64 }),
          ],
          {
            prices: [{ start: NOON - H, end: NOON + H, value: 24.8 }],
            feedIn: [{ from: null, price: 7.7 }],
          },
        ),
        FORMAT,
      ),
    );
    expect(kpis.pv).toMatchObject({ value: 6700, note: null });
    expect(kpis.grid).toMatchObject({
      value: 400,
      note: { key: "view-overview.kpi.note.exportPrice", params: { price: "7.7 ct Vergütung" } },
    });
    expect(kpis.battery).toMatchObject({
      value: 64,
      unit: "%",
      note: { key: "view-overview.kpi.note.charging", params: { power: "1200 W" } },
    });
    expect(kpis.consumption?.value).toBe(-400 + 6700 - 1200);
  });

  it("Einspeisung ohne Vergütung zeigt keinen Preis, Bezug immer den Tarif", () => {
    const prices = [{ start: NOON - H, end: NOON + H, value: 24.8 }];
    const feedIn = [{ from: null, price: 7.7 }];
    const noteAt = (power: number, extra: Partial<KpiInput>) => {
      const grid = { ...node("netz", "grid", power), parent: null };
      return byId(kpisOf(input([grid], extra), FORMAT)).grid?.note;
    };
    expect(noteAt(-400, { prices })).toEqual({ key: "view-overview.kpi.note.export", params: {} });
    expect(noteAt(400, { prices, feedIn })).toEqual({
      ...{ key: "view-overview.kpi.note.importPrice", params: { price: "24.8 ct" } },
    });
    expect(noteAt(400, { feedIn })).toEqual({ key: "view-overview.kpi.note.import", params: {} });
  });

  it("Vergütung von heute in der Zeitzone der Anlage", () => {
    // 18.04. 22:30 UTC ist in Berlin schon der 19.04.
    const live: SiteLive = {
      ...{ ts: Date.UTC(2026, 3, 18, 22, 30), home: null },
      nodes: [{ ...node("netz", "grid", -400), parent: null }],
    };
    const feedIn = [
      { from: null, price: 7.7 },
      { from: "2026-04-19", price: 7.3 },
    ];
    const price = (timezone: string) =>
      byId(kpisOf(input([], { live, feedIn, timezone }), FORMAT)).grid?.note?.params.price;
    expect(price("Europe/Berlin")).toBe("7.3 ct Vergütung");
    expect(price("UTC")).toBe("7.7 ct Vergütung");
  });

  it("Bezug ohne Tarif, Batterie entlädt bzw. ruht, ohne Batterie keine Kachel", () => {
    const base = [{ ...node("netz", "grid", 800), parent: null }];
    const discharge = byId(kpisOf(input([...base, node("a", "storage", 500)]), FORMAT));
    expect(discharge.grid?.note).toEqual({ key: "view-overview.kpi.note.import", params: {} });
    expect(discharge.battery?.note?.key).toBe("view-overview.kpi.note.discharging");
    const idle = byId(kpisOf(input([...base, node("a", "storage", 0.3)]), FORMAT));
    expect(idle.battery?.note).toEqual({ key: "view-overview.kpi.note.idle", params: {} });
    expect(kpisOf(input(base), FORMAT).map((kpi) => kpi.id)).toEqual(["consumption", "grid"]);
  });

  it("Verbrauch zählt verschachtelte Verbraucher nicht doppelt und nennt den größten der ersten Ebene", () => {
    const kpis = byId(
      kpisOf(
        input([
          { ...node("netz", "grid", 5100), parent: null },
          node("kreis", "circuit", null, { quality: null }),
          { ...node("wallbox", "consumer", 3700), parent: "kreis" },
          { ...node("auto", "consumer", 3700), parent: "wallbox" },
          node("trockner", "consumer", 0),
        ]),
        FORMAT,
      ),
    );
    expect(kpis.consumption).toMatchObject({
      value: 5100,
      note: { params: { home: "1400 W", name: "wallbox", power: "3700 W" } },
    });
  });

  it("ein Kreis mit Zähler ist eine Ebene wie früher der Messpunkt; der Netzknoten `grid` ohne Gerät", () => {
    const kpis = byId(
      kpisOf(
        input([
          { ...node("grid", "grid", 4000), parent: null },
          { ...node("uv", "circuit", 2500), parent: "grid" },
          { ...node("plug", "consumer", 2000), parent: "uv" },
          { ...node("wallbox", "consumer", 1500), parent: "grid" },
        ]),
        FORMAT,
      ),
    );
    expect(kpis.consumption).toMatchObject({
      value: 4000,
      note: { params: { home: "2500 W", name: "wallbox", power: "1500 W" } },
    });
    const noMeter = input([{ ...node("grid", "grid", null), parent: null, quality: null }]);
    expect(byId(kpisOf(noMeter, FORMAT)).consumption).toMatchObject({ value: null, note: null });
  });

  it("PV veraltet: letzter Wert mit Hinweis, auch beim Verbrauch, nicht am Netz", () => {
    const pv = node("dach", "producer", 3000, { quality: "stale" });
    const kpis = byId(kpisOf(input([pv, node("akku", "storage", 0, { soc: 50 })]), FORMAT));
    expect(kpis.pv).toMatchObject({ value: 3000, stale: true });
    expect(kpis.consumption).toMatchObject({ value: 3000, stale: true });
    expect(kpis.battery).toMatchObject({ value: 50, stale: false });
    expect(kpis.grid).toMatchObject({ value: 0, stale: false });
  });

  it("Batterie im Fehler: Ladestand mit Hinweis", () => {
    const akku = node("akku", "storage", 500, { soc: 50, quality: "error" });
    expect(byId(kpisOf(input([akku]), FORMAT)).battery).toMatchObject({ value: 50, stale: true });
  });

  it("PV nachts offline zählt 0 W ohne Hinweis", () => {
    const pv = node("dach", "producer", 12, { quality: "error" });
    const kpis = byId(kpisOf(input([pv]), FORMAT));
    expect(kpis.pv).toMatchObject({ value: 0, stale: false });
    expect(kpis.consumption).toMatchObject({ value: 0, stale: false });
  });

  it("ein Teil ohne Wert: „–“ ohne Hinweis", () => {
    const nodes = [
      node("dach", "producer", 3000),
      node("neu", "producer", null, { quality: null }),
    ];
    const kpis = byId(kpisOf(input(nodes), FORMAT));
    expect(kpis.pv).toMatchObject({ value: null, stale: false });
    expect(kpis.consumption).toMatchObject({ value: null, stale: false });
  });

  it("ein veralteter Verbraucher ist nicht der größte und steckt im Haus", () => {
    const nodes = [
      { ...node("netz", "grid", 4000), parent: null },
      node("wallbox", "consumer", 3700, { quality: "stale" }),
      node("trockner", "consumer", 800),
    ];
    expect(byId(kpisOf(input(nodes), FORMAT)).consumption?.note?.params).toEqual({
      ...{ home: "3200 W", name: "trockner", power: "800 W" },
    });
  });

  it("ohne laufende Verbraucher kein Zusatz beim Verbrauch", () => {
    const kpis = byId(kpisOf(input([node("trockner", "consumer", 0)]), FORMAT));
    expect(kpis.consumption?.note).toBeNull();
  });

  it("Prognose: Summe der Geräte für den ganzen heutigen Tag in der Zeitzone der Anlage", () => {
    // 2 kW von 00:00 bis 01:00 Berliner Zeit (22:00 UTC am Vortag) zählt, 23:30–00:30 nur halb
    const midnight = Date.UTC(2026, 3, 17, 22);
    const roof = [
      { start: midnight, end: midnight + H, value: 2000 },
      { start: midnight + 23.5 * H, end: midnight + 24.5 * H, value: 2000 },
    ];
    const carport = [{ start: NOON, end: NOON + H, value: 1000 }];
    const kpis = byId(
      kpisOf(input([node("dach", "producer", 0)], { forecasts: [roof, carport] }), FORMAT),
    );
    expect(kpis.pv?.note).toEqual({
      key: "view-overview.kpi.note.forecast",
      params: { energy: "4000 Wh" },
    });
  });
});

describe("Datenpunkte", () => {
  it("führt Snapshot und Änderungen zusammen und liest Prognose und Preise", () => {
    const entry = (device: string, capability: string, value: unknown) => ({
      device,
      capability,
      key: "slots",
      value,
      ts: 0,
      quality: "good" as const,
    });
    let points = mergeDatapoints(undefined, {
      datapoints: [
        entry("b-plane", "forecast.pv@1", [{ start: 0, end: H, power: 1000 }]),
        entry("tibber", "tariff.prices@1", [{ start: 0, end: H, price: 30 }]),
      ],
    });
    points = mergeDatapoints(points, {
      datapoints: [
        entry("a-plane", "forecast.pv@1", [{ start: 0, end: H, power: 500 }, { bad: 1 }]),
      ],
    });
    expect(forecastSeries(points)).toEqual([
      [{ start: 0, end: H, value: 500 }],
      [{ start: 0, end: H, value: 1000 }],
    ]);
    expect(priceSeries(points)).toEqual([{ start: 0, end: H, value: 30 }]);
    expect(priceSeries(undefined)).toBeNull();
  });
});
