import { createTestDeviceContext, FakeClock, flushPromises } from "@voltgate/sdk/testing";
import { describe, expect, it } from "vitest";
import { forecastSlots, remainingToday, simForecast } from "../src/forecast.js";
import { Simulation } from "../src/simulation.js";

const TZ = "Europe/Berlin";
const NOW = Date.parse("2026-06-10T12:00:00+02:00");

describe("sim-forecast", () => {
  it("liefert 48 Stundenslots mit Ertrag nur am Tag", () => {
    const slots = forecastSlots(NOW, { kwp: 10, weather: "sunny", error: 0, timezone: TZ });
    expect(slots).toHaveLength(48);
    expect(slots[0]?.start).toBe(Date.parse("2026-06-10T00:00:00+02:00"));
    expect(slots.filter((slot) => slot.power > 0).length).toBeGreaterThan(20);
    expect(slots[2]?.power).toBe(0);
  });

  it("skaliert mit dem Fehler und dem Wetter", () => {
    const base = { kwp: 10, weather: "sunny" as const, error: 0, timezone: TZ };
    const sum = (input: typeof base) =>
      forecastSlots(NOW, input).reduce((total, slot) => total + slot.power, 0);
    expect(sum({ ...base, error: -50 })).toBeCloseTo(sum(base) / 2, -2);
    expect(sum({ ...base, weather: "cloudy" as never })).toBeLessThan(sum(base) / 3);
  });

  it("Rest für heute nimmt im Lauf des Tages ab", () => {
    const slots = forecastSlots(NOW, { kwp: 10, weather: "sunny", error: 0, timezone: TZ });
    const morning = remainingToday(slots, Date.parse("2026-06-10T06:00:00+02:00"), TZ);
    const noon = remainingToday(slots, NOW, TZ);
    expect(morning).toBeGreaterThan(noon);
    expect(remainingToday(slots, Date.parse("2026-06-10T23:00:00+02:00"), TZ)).toBe(0);
  });

  it("nimmt ohne kWp die Nennleistung der simulierten PV und meldet alle 15 min", async () => {
    const clock = new FakeClock(NOW);
    const simulation = new Simulation(clock);
    simulation.plant.add({
      ...{ id: "pv", kind: "pv", kwp: 8, power: 0 },
      energy: { import: 0, export: 0 },
    } as never);
    const ctx = createTestDeviceContext({ clock, type: "sim-forecast" });
    const handle = await simForecast(() => simulation).create(ctx, { kwp: 0 });
    await handle.start?.();
    await flushPromises();
    const first = ctx.latest("forecast.pv@1");
    const expected = forecastSlots(NOW, { kwp: 8, weather: "sunny", error: 0, timezone: TZ });
    expect(first.slots).toEqual(expected);
    await clock.advanceAsync(15 * 60_000);
    expect(ctx.published).toHaveLength(2);
    await handle.stop?.();
  });
});
