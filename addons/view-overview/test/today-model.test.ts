import type { EnergyBucket } from "@voltgate/sdk/schema";
import { describe, expect, it } from "vitest";
import { sourcesOf, stackedParts } from "../src/today-model.js";

const bucket = (consumption: number, gridImport: number, batteryDischarge = 0) =>
  ({ consumption, gridImport, batteryDischarge }) as EnergyBucket;

describe("sourcesOf", () => {
  it("teilt den Verbrauch in Netz, Batterie und den Rest aus PV", () => {
    expect(sourcesOf(bucket(1000, 200, 100))).toEqual({ pv: 700, battery: 100, grid: 200 });
  });

  it("begrenzt Netz und Batterie auf den Verbrauch, nie negativ", () => {
    expect(sourcesOf(bucket(300, 500, 100))).toEqual({ pv: 0, battery: 0, grid: 300 });
    expect(sourcesOf(bucket(300, 200, 400))).toEqual({ pv: 0, battery: 100, grid: 200 });
    expect(sourcesOf(bucket(0, 0, 0))).toEqual({ pv: 0, battery: 0, grid: 0 });
  });
});

describe("stackedParts", () => {
  it("stapelt PV unten, darüber Batterie und Netz, relativ zur größten Stunde", () => {
    const parts = stackedParts([bucket(500, 500), bucket(1000, 200, 100), bucket(0, 0)]);
    expect(parts.map((part) => [part.source, part.x, part.height])).toEqual([
      ["grid", 0, 0.5],
      ["pv", 1 / 3, 0.7],
      ["battery", 1 / 3, 0.1],
      ["grid", 1 / 3, 0.2],
    ]);
    expect(parts[1]?.y).toBeCloseTo(0.3);
    expect(parts[3]?.y).toBeCloseTo(0);
    expect(parts.every((part) => part.width === 1 / 3)).toBe(true);
  });

  it("ohne Verbrauch keine Säulen", () => {
    expect(stackedParts([bucket(0, 0)])).toEqual([]);
    expect(stackedParts([])).toEqual([]);
  });
});
