import { FakeClock } from "@voltgate/sdk/testing";
import { describe, expect, it } from "vitest";
import { LoginRateLimiter, loginKey, MAX_KEYS } from "../../src/auth/rate-limit.js";

const lockedFor = (limiter: LoginRateLimiter, keys: string[]) => {
  try {
    limiter.check(keys);
    return 0;
  } catch (err) {
    return (err as { details: { retryAfter: number } }).details.retryAfter;
  }
};

describe("LoginRateLimiter", () => {
  it("Client nach 5, Anmeldename nach 20 Fehlern", () => {
    const limiter = new LoginRateLimiter(new FakeClock());
    for (let i = 0; i < 4; i++) limiter.recordFailure(["10.0.0.1"]);
    expect(lockedFor(limiter, ["10.0.0.1"])).toBe(0);
    limiter.recordFailure(["10.0.0.1"]);
    expect(lockedFor(limiter, ["10.0.0.1"])).toBe(60);
    const name = loginKey(" Jonas ");
    expect(name).toBe("login:jonas");
    for (let i = 0; i < 19; i++) limiter.recordFailure([name]);
    expect(lockedFor(limiter, [name])).toBe(0);
    limiter.recordFailure([name]);
    expect(lockedFor(limiter, ["10.0.0.9", name])).toBe(60);
  });

  it("Erfolg setzt die Schlüssel zurück, nach einer Stunde ohne Fehler beginnt die Zählung neu", () => {
    const clock = new FakeClock();
    const limiter = new LoginRateLimiter(clock);
    for (let i = 0; i < 4; i++) limiter.recordFailure(["a"]);
    limiter.recordSuccess(["a"]);
    limiter.recordFailure(["a"]);
    expect(lockedFor(limiter, ["a"])).toBe(0);
    for (let i = 0; i < 3; i++) limiter.recordFailure(["a"]);
    clock.advance(3600_000);
    limiter.recordFailure(["a"]);
    expect(lockedFor(limiter, ["a"])).toBe(0);
    expect(limiter.size).toBe(1);
    clock.advance(3600_000);
    expect(lockedFor(limiter, ["a"])).toBe(0);
    expect(limiter.size).toBe(0);
  });

  it("hält höchstens MAX_KEYS Schlüssel und verdrängt den mit dem ältesten Fehlversuch", () => {
    const clock = new FakeClock();
    const limiter = new LoginRateLimiter(clock);
    for (let i = 0; i < 5; i++) limiter.recordFailure(["alt"]);
    for (let i = 0; i < MAX_KEYS - 1; i++) {
      clock.advance(1);
      limiter.recordFailure([`k${i}`]);
    }
    expect(limiter.size).toBe(MAX_KEYS);
    expect(lockedFor(limiter, ["alt"])).toBeGreaterThan(0);
    limiter.recordFailure(["neu"]);
    expect(limiter.size).toBe(MAX_KEYS);
    expect(lockedFor(limiter, ["alt"])).toBe(0);
  });
});
