// Werte eines Zyklus für den Verlauf: nur Summen mit Qualität `good`, dazu Netzanteil und Preis
import type { DatapointEntry, LiveNode } from "@voltgate/sdk/schema";
import { describe, expect, it } from "vitest";
import { gridShareOf, sampleOf, tariffAt } from "../../src/history/sample.js";
import { liveHome } from "@voltgate/sdk/internal";

const node = (
  id: string,
  type: LiveNode["type"],
  power: number | null,
  extra: Partial<LiveNode> = {},
): LiveNode => ({
  ...{ id, type, name: id, parent: type === "grid" ? null : "netz", power },
  ...{ quality: "good" as const, ...extra },
});

const GRID = node("netz", "grid", 300);
const PV = node("pv", "producer", 4000);
const BATTERY = node("akku", "storage", -1200, { soc: 60 });
const PLUG = node("plug", "consumer", 500);

/** Werte wie im Core: `home` aus denselben Knoten */
const sample = (...nodes: LiveNode[]) =>
  Object.fromEntries(sampleOf({ ts: 0, home: liveHome(nodes), nodes }));

describe("sampleOf", () => {
  it("alle Werte gut", () => {
    expect(sample(GRID, PV, BATTERY, PLUG)).toEqual({
      ...{ "grid.power": 300, "pv.power": 4000, "battery.power": -1200, "battery.soc": 60 },
      ...{ "home.power": 2600, "consumer:plug.power": 500 },
    });
  });

  it("PV mittags ausgefallen: kein pv.power und kein home.power", () => {
    expect(sample(GRID, { ...PV, quality: "error" }, BATTERY)).toEqual({
      ...{ "grid.power": 300, "battery.power": -1200, "battery.soc": 60 },
    });
  });

  it("PV nachts offline: 0 W, home.power bleibt", () => {
    expect(sample(GRID, node("pv", "producer", 8, { quality: "error" }))).toEqual({
      ...{ "grid.power": 300, "pv.power": 0, "home.power": 300 },
    });
  });

  it("Batterie veraltet: weder Leistung noch Ladestand noch Haus", () => {
    expect(sample(GRID, PV, { ...BATTERY, quality: "stale" })).toEqual({
      ...{ "grid.power": 300, "pv.power": 4000 },
    });
  });

  it("einer von zwei Speichern veraltet: kein Mittelwert der übrigen", () => {
    const second = node("akku2", "storage", 0, { soc: 90, quality: "stale" });
    const values = sample(GRID, BATTERY, second);
    expect(values).toEqual({ "grid.power": 300 });
  });

  it("Steckdose veraltet: keine eigene Reihe, ihr Verbrauch steckt im Haus", () => {
    expect(sample(GRID, { ...PLUG, quality: "stale" })).toEqual({
      ...{ "grid.power": 300, "home.power": 300 },
    });
  });

  it("leere Anlage: keine Werte", () => {
    expect(sample()).toEqual({});
    expect(sample(node("netz", "grid", null, { quality: null }))).toEqual({});
  });
});

describe("gridShareOf", () => {
  it("Anteil des Bezugs an Netz, PV und Entladung; ohne Netzwert null", () => {
    const share = (values: Record<string, number>) => gridShareOf(new Map(Object.entries(values)));
    expect(share({ "grid.power": 500, "pv.power": 1000, "battery.power": 500 })).toBe(0.25);
    expect(share({ "grid.power": -500, "pv.power": 1000 })).toBe(0);
    expect(share({ "grid.power": 0 })).toBe(0);
    expect(share({ "pv.power": 1000 })).toBeNull();
  });
});

describe("tariffAt", () => {
  const entry = (device: string, key: string, value: unknown): DatapointEntry => ({
    ...{ device, capability: "tariff.prices@1", key, value, ts: 0, quality: "good" },
  });
  const slots = [
    { start: 0, end: 100, price: 20 },
    { start: 100, end: 200, price: 30 },
    { start: "kaputt", end: 300, price: 40 },
  ];
  const entries = [entry("tibber", "slots", slots), entry("tibber", "currency", "EUR")];

  it("Preis des Slots, in dem der Zeitpunkt liegt; das Ende gehört zum nächsten", () => {
    expect(tariffAt(entries, 99)).toEqual({ price: 20, currency: "EUR" });
    expect(tariffAt(entries, 100)).toEqual({ price: 30, currency: "EUR" });
  });

  it("ohne passenden Slot bzw. ohne Tarif null", () => {
    expect(tariffAt(entries, 250)).toEqual({ price: null, currency: "EUR" });
    expect(tariffAt([], 0)).toEqual({ price: null, currency: null });
  });
});
