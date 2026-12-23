import type { EnergyBucket } from "@voltgate/sdk/schema";
import { describe, expect, it } from "vitest";
import { scaleTop, sourcesOf, stackedChart } from "../src/today-model.js";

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

describe("scaleTop", () => {
  it("ohne Ausreißer der größte Verbrauch", () => {
    expect(scaleTop([500, 1000, 0, 800])).toBe(1000);
    expect(scaleTop([600, 11_000])).toBe(11_000);
  });

  it("mit Ausreißern das 1,5-Fache der höchsten übrigen Stunde", () => {
    // Median 600, Ausreißer über 2400: die drei Ladestunden
    const night = [600, 600, 600, 7500, 11_000, 11_000, 800, 500, 400, 1100, 550];
    expect(scaleTop(night)).toBeCloseTo(1650);
  });

  it("höchstens der größte Verbrauch, ohne Verbrauch 0", () => {
    // Median 100: 410 Wh ist ein Ausreißer, das 1,5-Fache von 300 Wh läge darüber
    expect(scaleTop([100, 100, 100, 100, 300, 410])).toBe(410);
    expect(scaleTop([0, 0])).toBe(0);
    expect(scaleTop([])).toBe(0);
  });
});

describe("stackedChart", () => {
  it("stapelt PV unten, darüber Batterie und Netz, relativ zur größten Stunde", () => {
    const { parts, capped } = stackedChart([
      bucket(500, 500),
      bucket(1000, 200, 100),
      bucket(0, 0),
    ]);
    expect(parts.map((part) => [part.source, part.x, part.height])).toEqual([
      ["grid", 0, 0.5],
      ["pv", 1 / 3, 0.7],
      ["battery", 1 / 3, 0.1],
      ["grid", 1 / 3, 0.2],
    ]);
    expect(parts[1]?.y).toBeCloseTo(0.3);
    expect(parts[3]?.y).toBeCloseTo(0);
    expect(parts.every((part) => part.width === 1 / 3)).toBe(true);
    expect(capped).toEqual([]);
  });

  it("kappt Ausreißer auf die volle Höhe, die Anteile der Quellen bleiben", () => {
    const night = [400, 400, 400, 400, 8000, 600].map((value) => bucket(value, value));
    night[5] = bucket(600, 200);
    const { parts, capped } = stackedChart(night);
    expect(capped).toHaveLength(1);
    expect(capped[0]?.x).toBeCloseTo(4 / 6);
    expect(capped[0]?.width).toBeCloseTo(1 / 6);
    const at = (hour: number) => parts.filter((part) => Math.abs(part.x - hour / 6) < 1e-9);
    expect(at(4).map((part) => [part.source, part.y, part.height])).toEqual([["grid", 0, 1]]);
    // Skala 900 Wh: 600 Wh füllen zwei Drittel, davon 400 Wh aus PV
    const last = at(5);
    expect(last.map((part) => part.source)).toEqual(["pv", "grid"]);
    expect(last[0]?.height).toBeCloseTo(400 / 900);
    expect(last[1]?.y).toBeCloseTo(1 / 3);
  });

  it("ohne Verbrauch keine Säulen", () => {
    expect(stackedChart([bucket(0, 0)])).toEqual({ parts: [], capped: [] });
    expect(stackedChart([])).toEqual({ parts: [], capped: [] });
  });
});
