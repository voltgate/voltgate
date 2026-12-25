import type { DatapointEntry } from "@voltgate/sdk/schema";
import { describe, expect, it } from "vitest";
import { strategyImage } from "../../src/control/strategy-image.js";

const H = 3_600_000;

function entry(device: string, key: string, value: unknown, quality = "good"): DatapointEntry {
  return { device, capability: "forecast.pv@1", key, value, ts: 0, quality } as DatapointEntry;
}

function imageWith(entries: DatapointEntry[]) {
  return strategyImage({
    nodes: [],
    image: { ts: 0, nodes: new Map() },
    consumers: [],
    siteWide: (capability) => (capability === "forecast.pv@1" ? entries : []),
    timezone: "Europe/Berlin",
    dryRun: false,
  });
}

describe("strategyImage: PV-Prognose", () => {
  it("summiert alle Geräte mit forecast.pv@1 (Dachflächen)", () => {
    const image = imageWith([
      entry("sued", "slots", [{ start: 0, end: H, power: 1000 }]),
      entry("sued", "remainingToday", 4000),
      entry("west", "slots", [
        { start: 0, end: H, power: 500 },
        { start: H, end: 2 * H, power: 200 },
      ]),
      entry("west", "remainingToday", 1500),
    ]);
    expect(image.forecast).toEqual({
      slots: [
        { start: 0, end: H, value: 1500 },
        { start: H, end: 2 * H, value: 200 },
      ],
      remainingToday: 5500,
    });
  });

  it("lässt Geräte mit Fehler weg, ohne Prognose null", () => {
    const image = imageWith([
      entry("sued", "slots", [{ start: 0, end: H, power: 1000 }]),
      entry("west", "slots", [{ start: 0, end: H, power: 500 }], "error"),
      entry("west", "remainingToday", 1500, "error"),
    ]);
    expect(image.forecast).toEqual({
      slots: [{ start: 0, end: H, value: 1000 }],
      remainingToday: null,
    });
    expect(imageWith([]).forecast).toBeNull();
  });
});

describe("strategyImage: Tarif", () => {
  const price = (device: string, value: number, quality = "good"): DatapointEntry[] =>
    [
      {
        ...{ device, capability: "tariff.prices@1", key: "slots", ts: 0 },
        value: [{ start: 0, end: H, price: value }],
        quality,
      } as DatapointEntry,
      { device, capability: "tariff.prices@1", key: "currency", value: "EUR", ts: 0, quality },
    ] as DatapointEntry[];

  const tariffOf = (entries: DatapointEntry[]) =>
    strategyImage({
      nodes: [],
      image: { ts: 0, nodes: new Map() },
      consumers: [],
      siteWide: (capability) => (capability === "tariff.prices@1" ? entries : []),
      timezone: "Europe/Berlin",
      dryRun: false,
    }).tariff;

  it("nimmt das erste Gerät ohne Fehler", () => {
    const tariff = tariffOf([...price("gestoert", 1, "error"), ...price("tibber", 25)]);
    expect(tariff).toEqual({ slots: [{ start: 0, end: H, value: 25 }], currency: "EUR" });
  });

  it("nur Geräte mit Fehler: kein Tarif", () => {
    expect(tariffOf(price("gestoert", 1, "error"))).toBeNull();
  });

  it("ein älterer Abruf (stale) gilt weiter", () => {
    expect(tariffOf(price("tibber", 30, "stale"))?.slots).toEqual([
      { start: 0, end: H, value: 30 },
    ]);
  });
});

describe("strategyImage: Knoten", () => {
  it("Settings nur bei Speichern", () => {
    const settings = { holdWhile: ["wallbox"], capacity: 10 };
    const image = strategyImage({
      nodes: [
        { id: "speicher", type: "storage", name: "Speicher", parent: "netz", settings },
        { id: "netz", type: "grid", name: "Netz", parent: null, settings: { maxPower: 1 } },
      ],
      image: { ts: 0, nodes: new Map() },
      consumers: [],
      siteWide: () => [],
      timezone: "Europe/Berlin",
      dryRun: false,
    });
    expect(image.nodes[0]?.settings).toEqual(settings);
    expect(image.nodes[1]).not.toHaveProperty("settings");
  });
});
