import { describe, expect, it } from "vitest";
import { sunTimes } from "../src/sun.js";
import { dayOf, timeOfDay } from "../src/time.js";

const FREIBURG = { lat: 47.99, lon: 7.88 };
const BERLIN = "Europe/Berlin";

/** Uhrzeit in Minuten seit 00:00 Ortszeit */
function minutesOf(ts: number, timezone: string): number {
  const [hours = 0, minutes = 0] = timeOfDay(ts, timezone).split(":").map(Number);
  return hours * 60 + minutes;
}

function expectNear(ts: number, expected: string, timezone: string): void {
  const [hours = 0, minutes = 0] = expected.split(":").map(Number);
  expect(Math.abs(minutesOf(ts, timezone) - (hours * 60 + minutes))).toBeLessThanOrEqual(2);
}

describe("sunTimes", () => {
  // Referenzwerte nach dem Rechner der NOAA (gml.noaa.gov/grad/solcalc), ± 2 min
  it("Freiburg im April (Sommerzeit): etwa 06:34 und 20:22", () => {
    const times = sunTimes("2026-04-18", FREIBURG.lat, FREIBURG.lon, BERLIN);
    expectNear(times!.sunrise, "06:34", BERLIN);
    expectNear(times!.sunset, "20:22", BERLIN);
  });

  it("Freiburg zur Wintersonnenwende (Winterzeit): etwa 08:15 und 16:37", () => {
    const times = sunTimes("2026-12-21", FREIBURG.lat, FREIBURG.lon, BERLIN);
    expectNear(times!.sunrise, "08:15", BERLIN);
    expectNear(times!.sunset, "16:37", BERLIN);
  });

  it("New York am 4. Juli: etwa 05:29 und 20:31", () => {
    const times = sunTimes("2026-07-04", 40.71, -74.01, "America/New_York");
    expectNear(times!.sunrise, "05:29", "America/New_York");
    expectNear(times!.sunset, "20:31", "America/New_York");
  });

  it("Polartag und Polarnacht: null", () => {
    expect(sunTimes("2026-06-21", 69.65, 18.96, "Europe/Oslo")).toBeNull();
    expect(sunTimes("2026-12-21", 69.65, 18.96, "Europe/Oslo")).toBeNull();
    expect(sunTimes("2026-03-20", 69.65, 18.96, "Europe/Oslo")).not.toBeNull();
  });

  it("beide Zeiten liegen am verlangten Tag der Zeitzone, auch fern von UTC", () => {
    for (const [lat, lon, timezone] of [
      [-36.85, 174.76, "Pacific/Auckland"],
      [21.31, -157.86, "Pacific/Honolulu"],
      [FREIBURG.lat, FREIBURG.lon, BERLIN],
    ] as const) {
      const times = sunTimes("2026-01-10", lat, lon, timezone)!;
      expect(dayOf(times.sunrise, timezone)).toBe("2026-01-10");
      expect(dayOf(times.sunset, timezone)).toBe("2026-01-10");
      expect(times.sunset).toBeGreaterThan(times.sunrise);
    }
  });

  it("Zeitzone weit weg von der Länge: Tag bleibt der verlangte", () => {
    // Freiburg in der Zeitzone von Tokio: Sonnenaufgang ist dort nachmittags
    const times = sunTimes("2026-04-18", FREIBURG.lat, FREIBURG.lon, "Asia/Tokyo")!;
    expect(dayOf(times.sunrise, "Asia/Tokyo")).toBe("2026-04-18");
    expect(dayOf(times.sunset, "Asia/Tokyo")).toBe("2026-04-18");
  });
});
