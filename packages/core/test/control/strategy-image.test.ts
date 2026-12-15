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
