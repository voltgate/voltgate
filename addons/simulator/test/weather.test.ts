import { createTestDeviceContext, FakeClock, flushPromises } from "@voltgate/sdk/testing";
import { describe, expect, it } from "vitest";
import { Simulation } from "../src/simulation.js";
import { isDayAt, simWeather, temperatureAt, weatherValues } from "../src/weather.js";

const TZ = "Europe/Berlin";
const FREIBURG = { lat: 47.99, lon: 7.85, timezone: TZ };
const at = (time: string) => Date.parse(`2026-06-10T${time}+02:00`);

describe("sim-weather", () => {
  it("ordnet das Szenario einer Wetterlage zu", () => {
    expect(weatherValues(at("12:00:00"), "sunny", FREIBURG)).toMatchObject({
      ...{ condition: "clear", cloudCover: 5, isDay: true, source: "Simulator" },
    });
    expect(weatherValues(at("12:00:00"), "mixed", FREIBURG).condition).toBe("partly-cloudy");
    expect(weatherValues(at("12:00:00"), "cloudy", FREIBURG).condition).toBe("overcast");
    expect(weatherValues(at("12:00:00"), "sunny", FREIBURG)).not.toHaveProperty("sourceUrl");
  });

  it("Temperatur als Tageskurve: 17 °C um 15 Uhr, 6 °C um 3 Uhr, in der Zeitzone", () => {
    expect(temperatureAt(at("15:00:00"), TZ)).toBe(17);
    expect(temperatureAt(at("03:00:00"), TZ)).toBe(6);
    expect(temperatureAt(at("09:00:00"), TZ)).toBe(11.5);
    expect(temperatureAt(at("21:00:00"), "America/New_York")).toBe(17);
  });

  it("Tag nach Sonnenauf- und -untergang am Standort, ohne Standort 6–20 Uhr", () => {
    expect(isDayAt(at("05:00:00"), FREIBURG)).toBe(false);
    expect(isDayAt(at("06:00:00"), FREIBURG)).toBe(true);
    expect(isDayAt(at("21:00:00"), FREIBURG)).toBe(true);
    expect(isDayAt(at("22:00:00"), FREIBURG)).toBe(false);
    const nowhere = { lat: null, lon: null, timezone: TZ };
    expect(isDayAt(at("05:59:00"), nowhere)).toBe(false);
    expect(isDayAt(at("06:00:00"), nowhere)).toBe(true);
    expect(isDayAt(at("20:00:00"), nowhere)).toBe(false);
  });

  it("meldet alle 15 min mit dem Wetter des Szenarios", async () => {
    const clock = new FakeClock(at("12:00:00"));
    const simulation = new Simulation(clock);
    simulation.configure("cloudy", 5);
    const ctx = createTestDeviceContext({
      ...{ clock, type: "sim-weather", location: FREIBURG },
      permissions: { location: "read" },
    });
    const handle = await simWeather(() => simulation).create(ctx, {});
    await handle.start?.();
    await flushPromises();
    expect(ctx.latest("weather@1")).toMatchObject({ condition: "overcast", isDay: true });
    await clock.advanceAsync(15 * 60_000);
    expect(ctx.published).toHaveLength(2);
    await handle.stop?.();
    simulation.stop();
  });
});
