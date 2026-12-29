import { describe, expect, it } from "vitest";
import { RingBuffer } from "../../src/history/ring-buffer.js";

const SPAN = 1000;

describe("RingBuffer", () => {
  it("liefert Werte ab `since` (inklusive), je Schlüssel", () => {
    const buffer = new RingBuffer(SPAN);
    for (const ts of [10, 20, 30]) buffer.add("grid", ts, ts * 2);
    buffer.add("pv", 20, 5);
    expect(buffer.since("grid", 20)).toEqual([
      { ts: 20, value: 40 },
      { ts: 30, value: 60 },
    ]);
    expect(buffer.since("grid")).toHaveLength(3);
    expect(buffer.since("grid", 31)).toEqual([]);
    expect(buffer.since("unknown")).toEqual([]);
    expect(buffer.keys()).toEqual(["grid", "pv"]);
  });

  it("vergisst Werte, die älter als die Spanne sind", () => {
    const buffer = new RingBuffer(SPAN);
    buffer.add("grid", 0, 1);
    buffer.add("grid", 1, 2);
    buffer.add("grid", SPAN, 3);
    // Genau die Spanne alt zählt noch
    expect(buffer.since("grid").map((point) => point.ts)).toEqual([0, 1, SPAN]);
    buffer.add("grid", SPAN + 1, 4);
    expect(buffer.since("grid").map((point) => point.ts)).toEqual([1, SPAN, SPAN + 1]);
  });

  it("behält beim Verdichten Reihenfolge und Werte", () => {
    const buffer = new RingBuffer(SPAN);
    const total = 5000;
    for (let ts = 0; ts < total; ts++) {
      buffer.add("grid", ts, ts * 2);
      const points = buffer.since("grid");
      const first = Math.max(0, ts - SPAN);
      // Vor, während und nach jedem Verdichten derselbe Ausschnitt
      expect([points.length, points[0], points.at(-1)]).toEqual([
        ts - first + 1,
        { ts: first, value: first * 2 },
        { ts, value: ts * 2 },
      ]);
    }
    const points = buffer.since("grid");
    expect(points.every((point, i) => point.ts === total - 1 - SPAN + i)).toBe(true);
    expect(points.every((point) => point.value === point.ts * 2)).toBe(true);
  });
});
