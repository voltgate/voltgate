import { describe, expect, it } from "vitest";
import { createTestDeviceContext, FakeClock, flushPromises } from "../../src/testing/index.js";
import { startPolling } from "../../src/worker.js";

const INTERVAL = 5_000;

/** Abfrage, deren Verhalten der Test je Takt festlegt: Fehlermeldung bzw. Dauer in ms */
function scripted() {
  const clock = new FakeClock();
  const ctx = createTestDeviceContext({ clock });
  const plan = { error: null as string | null, ms: 0 };
  const poll = async () => {
    if (plan.ms > 0) await new Promise<void>((resolve) => clock.setTimeout(resolve, plan.ms));
    if (plan.error) throw new Error(plan.error);
  };
  return { clock, ctx, plan, poll };
}

describe("startPolling", () => {
  it("meldet Folgefehler mit anderer Meldung als debug und das Ende mit failures", async () => {
    const { clock, ctx, plan, poll } = scripted();
    plan.error = "timeout";
    const polling = startPolling(ctx, INTERVAL, poll);
    await flushPromises();
    await clock.advanceAsync(INTERVAL);
    plan.error = "HTTP 401";
    await clock.advanceAsync(INTERVAL);
    plan.error = null;
    await clock.advanceAsync(INTERVAL);
    polling.stop();
    expect(ctx.lines).toEqual([
      'level=warn msg="device poll failed" error=timeout',
      'level=debug msg="device poll failed" error="HTTP 401" repeated=3',
      'level=info msg="device reachable again" failures=3',
    ]);
    expect(ctx.statuses.map((s) => s.state)).toEqual(["error", "error", "error", "ok"]);
    expect(ctx.statuses[2]).toEqual({ state: "error", message: "HTTP 401" });
  });

  it("meldet Beginn und Ende langsamer Abfragen je einmal", async () => {
    const { clock, ctx, plan, poll } = scripted();
    plan.ms = 6_000;
    const polling = startPolling(ctx, INTERVAL, poll);
    await clock.advanceAsync(6_000);
    await clock.advanceAsync(10_000);
    await clock.advanceAsync(6_000);
    plan.ms = 0;
    await clock.advanceAsync(10_000);
    await clock.advanceAsync(INTERVAL);
    polling.stop();
    expect(ctx.lines).toEqual([
      'level=debug msg="device poll slow" ms=6000 intervalMs=5000',
      'level=debug msg="device poll on time" slow=3',
    ]);
    expect(ctx.statuses.every((s) => s.state === "ok")).toBe(true);
  });

  it("loggt bei Abfragen im Takt nichts", async () => {
    const { clock, ctx, poll } = scripted();
    const polling = startPolling(ctx, INTERVAL, poll);
    await clock.advanceAsync(3 * INTERVAL);
    polling.stop();
    expect(ctx.lines).toEqual([]);
    expect(ctx.statuses).toHaveLength(4);
  });
});
