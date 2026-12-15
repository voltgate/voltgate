import { describe, expect, it } from "vitest";
import { FakeClock } from "../../src/testing/fake-clock.js";
import { createTestLogger } from "../../src/testing/logfmt.js";

describe("FakeClock", () => {
  it("feuert Timer in zeitlicher Reihenfolge mit passender Uhrzeit", () => {
    const clock = new FakeClock(1000);
    const calls: string[] = [];
    clock.setTimeout(() => calls.push(`b@${clock.now()}`), 200);
    clock.setTimeout(() => calls.push(`a@${clock.now()}`), 100);
    clock.advance(150);
    expect(calls).toEqual(["a@1100"]);
    clock.advance(100);
    expect(calls).toEqual(["a@1100", "b@1200"]);
    expect(clock.now()).toBe(1250);
  });

  it("wiederholt Intervalle und stoppt nach cancel", () => {
    const clock = new FakeClock();
    let count = 0;
    const handle = clock.setInterval(() => count++, 10);
    clock.advance(35);
    expect(count).toBe(3);
    handle.cancel();
    clock.advance(100);
    expect(count).toBe(3);
    expect(clock.pending).toBe(0);
  });

  it("arbeitet async Abläufe zwischen Timern ab", async () => {
    const clock = new FakeClock();
    const seen: number[] = [];
    const tick = async () => {
      await Promise.resolve();
      seen.push(clock.now());
      if (seen.length < 3) clock.setTimeout(() => void tick(), 10);
    };
    clock.setTimeout(() => void tick(), 10);
    await clock.advanceAsync(100);
    expect(seen.length).toBe(3);
  });
});

describe("createTestLogger", () => {
  it("sammelt Zeilen mit Feldern des Child-Loggers", () => {
    const { logger, lines } = createTestLogger();
    logger.child({ addon: "x" }).info("started", { n: 1 });
    expect(lines).toEqual(["level=info msg=started addon=x n=1"]);
  });
});
