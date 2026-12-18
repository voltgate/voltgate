import type { DatapointEntry } from "@voltgate/sdk/schema";
import { describe, expect, it } from "vitest";
import { conditionKey, safeUrl, weatherIcon, weatherOf } from "../src/weather.js";

function entries(device: string, values: Record<string, unknown>, quality = "good") {
  return Object.entries(values).map(
    ([key, value]) =>
      [
        `${device}/weather@1/${key}`,
        { device, capability: "weather@1", key, value, ts: 0, quality },
      ] as [string, DatapointEntry],
  );
}

describe("weatherOf", () => {
  it("nimmt das erste Gerät nach Id", () => {
    const map = new Map([
      ...entries("z-wetter", { temperature: 3, condition: "snow" }),
      ...entries("a-wetter", { temperature: 20, condition: "clear", isDay: false }),
    ]);
    expect(weatherOf(map)).toEqual({
      ...{ condition: "clear", temperature: 20, isDay: false },
      ...{ source: null, sourceUrl: null },
    });
  });

  it("ohne Gerät, ohne gute Temperatur oder mit unbekannter Lage", () => {
    expect(weatherOf(undefined)).toBeNull();
    expect(weatherOf(new Map(entries("w", { temperature: 20 }, "stale")))).toBeNull();
    expect(weatherOf(new Map(entries("w", { temperature: "warm" })))).toBeNull();
    const unknown = weatherOf(new Map(entries("w", { temperature: 1, condition: "hail" })));
    expect(unknown?.condition).toBeNull();
  });

  it("Icon und Text je Wetterlage", () => {
    const base = { temperature: 1, source: null, sourceUrl: null };
    expect(weatherIcon({ ...base, condition: "partly-cloudy", isDay: true })).toBe("cloudsun");
    expect(weatherIcon({ ...base, condition: "fog", isDay: true })).toBe("cloud");
    expect(weatherIcon({ ...base, condition: null, isDay: true })).toBeNull();
    expect(conditionKey({ ...base, condition: "clear", isDay: true })).toBe(
      "view-overview.weather.clear.day",
    );
    expect(conditionKey({ ...base, condition: "rain", isDay: false })).toBe(
      "view-overview.weather.rain",
    );
  });

  it("Links nur mit http(s)", () => {
    expect(safeUrl("https://open-meteo.com/")).toBe("https://open-meteo.com/");
    expect(safeUrl("javascript:alert(1)")).toBeNull();
    expect(safeUrl("")).toBeNull();
  });
});
