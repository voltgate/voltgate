// Snapshot und Änderungen des WS-Themas `datapoints`
import { describe, expect, it } from "vitest";
import { mergeDatapoints } from "../src/datapoints.js";
import type { DatapointEntry } from "../src/schema/capabilities.js";

const point = (device: string, key: string, value: unknown, capability = "meter.power@1") =>
  ({ device, capability, key, value, ts: 1, quality: "good" }) satisfies DatapointEntry;

describe("mergeDatapoints", () => {
  it("spätere Werte ersetzen frühere an ihrem Platz, neue kommen dazu", () => {
    const first = mergeDatapoints(undefined, {
      datapoints: [point("wb", "power", 1), point("wb", "energy", 5)],
    });
    const next = mergeDatapoints(first, {
      datapoints: [point("wb", "power", 2), point("pv", "power", 3)],
    });
    expect(next).toEqual([
      point("wb", "power", 2),
      point("wb", "energy", 5),
      point("pv", "power", 3),
    ]);
    // Der alte Stand bleibt unverändert
    expect(first[0]?.value).toBe(1);
  });

  it("Schlüssel sind Gerät, Capability und Datenpunkt", () => {
    const entries = [
      point("a", "on", true, "switch@1"),
      point("a", "on", 1, "x@1"),
      point("b", "on", true, "switch@1"),
    ];
    expect(mergeDatapoints([], { datapoints: entries })).toEqual(entries);
  });

  it.each([null, undefined, {}, { datapoints: [] }])("%j ergibt den alten Stand", (payload) => {
    const previous = [point("wb", "power", 1)];
    expect(mergeDatapoints(previous, payload)).toEqual(previous);
    expect(mergeDatapoints(undefined, payload)).toEqual([]);
  });
});
