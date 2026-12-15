import { describe, expect, it } from "vitest";
import { createClock, effectiveStartTime, effectiveTimeScale } from "../src/clock.js";

describe("createClock", () => {
  it("feuert mit timeScale 60 einen 60-s-Timer nach etwa 1 s", async () => {
    const clock = createClock(60);
    const startReal = performance.now();
    const startClock = clock.now();
    await new Promise<void>((resolve) => clock.setTimeout(resolve, 60_000));
    const elapsedReal = performance.now() - startReal;
    expect(elapsedReal).toBeGreaterThanOrEqual(900);
    expect(elapsedReal).toBeLessThan(1500);
    expect(clock.now() - startClock).toBeGreaterThanOrEqual(59_000);
  });

  it("beginnt bei der echten Zeit", () => {
    const clock = createClock(600);
    expect(Math.abs(clock.now() - Date.now())).toBeLessThan(1000);
  });

  it("stoppt Intervalle nach cancel", async () => {
    const clock = createClock(100);
    let count = 0;
    const handle = clock.setInterval(() => count++, 1000);
    await new Promise((r) => setTimeout(r, 55));
    handle.cancel();
    const seen = count;
    await new Promise((r) => setTimeout(r, 40));
    expect(seen).toBeGreaterThanOrEqual(3);
    expect(count).toBe(seen);
  });
});

describe("effectiveTimeScale", () => {
  it("ignoriert timeScale in Produktion", () => {
    expect(effectiveTimeScale(60, { NODE_ENV: "production" })).toBe(1);
    expect(effectiveTimeScale(60, { NODE_ENV: "development" })).toBe(60);
    expect(effectiveTimeScale(undefined, {})).toBe(1);
  });
});

describe("Startzeit", () => {
  it("beginnt bei startAt und läuft von dort weiter", () => {
    const start = Date.parse("2026-06-21T10:00:00+02:00");
    const clock = createClock(60, start);
    expect(clock.now() - start).toBeGreaterThanOrEqual(0);
    expect(clock.now() - start).toBeLessThan(60_000);
  });

  it("gilt nur außerhalb von Produktion", () => {
    const iso = "2026-06-21T10:00:00+02:00";
    expect(effectiveStartTime(iso, {})).toBe(Date.parse(iso));
    expect(effectiveStartTime(iso, { NODE_ENV: "production" })).toBeUndefined();
    expect(effectiveStartTime(undefined, {})).toBeUndefined();
  });
});
