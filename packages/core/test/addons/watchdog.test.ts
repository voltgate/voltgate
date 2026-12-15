import { FakeClock } from "@voltgate/sdk/testing";
import { afterEach, describe, expect, it } from "vitest";
import { Backoff, Heartbeat } from "../../src/addons/watchdog.js";
import { createClock } from "../../src/clock.js";
import {
  HELLO_DIST,
  setupAdmin,
  SIDECAR_DIST,
  startTestCore,
  waitFor,
  zipAddon,
  type TestCore,
} from "../helpers.js";

let core: TestCore | undefined;

afterEach(async () => {
  await core?.stop();
  core = undefined;
});

describe("Heartbeat", () => {
  it("meldet nach 3 fehlenden Antworten, spätestens nach 20 s", () => {
    const clock = new FakeClock();
    const pings: number[] = [];
    let unresponsive = -1;
    const heartbeat = new Heartbeat(
      clock,
      { heartbeatMs: 5000, maxMissed: 3 },
      (seq) => pings.push(seq),
      () => (unresponsive = clock.now()),
    );
    const start = clock.now();
    heartbeat.start();
    clock.advance(10_000);
    heartbeat.pong();
    clock.advance(15_000);
    expect(unresponsive).toBe(-1);
    clock.advance(5_000);
    expect(unresponsive - start).toBe(30_000);
    expect(pings).toEqual([1, 2, 3, 4, 5]);
  });
});

describe("Backoff", () => {
  it("verdoppelt bis 5 min und setzt zurück", () => {
    const backoff = new Backoff(1000, 300_000);
    const delays = Array.from({ length: 11 }, () => backoff.next());
    expect(delays).toEqual([
      1000, 2000, 4000, 8000, 16000, 32000, 64000, 128000, 256000, 300000, 300000,
    ]);
    backoff.reset();
    expect(backoff.next()).toBe(1000);
  });
});

/** Echte Uhr im Zeitraffer 10: 5 s Heartbeat sind 0,5 s, die Grenze von 20 s sind 2 s */
async function scaledCore() {
  core = await startTestCore({}, {}, { clock: createClock(10) });
  const cookie = await setupAdmin(core);
  const headers = {
    cookie: `voltgate_session=${cookie}`,
    origin: "http://localhost:80",
    host: "localhost:80",
  };
  return { core, headers };
}

async function stateOf(c: TestCore, id: string) {
  return (await c.app.inject({ method: "GET", url: `/api/v1/addons/${id}` })).json().status;
}

async function install(c: TestCore, headers: Record<string, string>, dir: string, id: string) {
  const zip = Buffer.from(zipAddon(dir));
  await c.app.inject({
    method: "POST",
    url: "/api/v1/addons",
    headers: { ...headers, "content-type": "application/zip" },
    payload: zip,
  });
  await c.app.inject({
    method: "PUT",
    url: `/api/v1/addons/${id}/enabled`,
    headers,
    payload: { enabled: true, confirm: true },
  });
  await waitFor(async () => (await stateOf(c, id)).state === "running");
}

describe("Watchdog", () => {
  it("beendet einen hängenden Worker nach ≤ 20 s und startet ihn neu; der Core bleibt ansprechbar", async () => {
    const { core: c, headers } = await scaledCore();
    await install(c, headers, HELLO_DIST, "hello-worker");
    const started = c.ctx.clock.now();
    const hang = c.app.inject({
      method: "POST",
      url: "/api/v1/addons/hello-worker/routes/hang",
      headers,
    });
    const before = performance.now();
    const health = await c.app.inject({ method: "GET", url: "/api/v1/system/health" });
    expect(health.statusCode).toBe(200);
    expect(performance.now() - before).toBeLessThan(100);
    await waitFor(async () => (await stateOf(c, "hello-worker")).state === "restarting", 4000);
    expect(c.ctx.clock.now() - started).toBeLessThanOrEqual(25_000);
    // Die Anfrage endet nach dem RPC-Timeout (10 s), also vor dem Watchdog (20 s)
    expect((await hang).statusCode).toBe(504);
    expect(c.logs.join("\n")).toMatch(/addon worker unresponsive.*missedHeartbeats=3/);
    await waitFor(async () => (await stateOf(c, "hello-worker")).state === "running", 4000);
    expect((await stateOf(c, "hello-worker")).restarts).toBe(1);
  });
});

describe("Sidecar (runtime process)", () => {
  it("startet, beantwortet RPC, wird nach einem Kill neu gestartet und beim Stoppen beendet", async () => {
    const { core: c, headers } = await scaledCore();
    await install(c, headers, SIDECAR_DIST, "hello-sidecar");
    const pidOf = async () =>
      (await c.app.inject({ url: "/api/v1/addons/hello-sidecar/routes/pid", headers })).json()
        .pid as number;
    const first = await pidOf();
    expect(first).toBeGreaterThan(0);
    const counter = await c.app.inject({
      url: "/api/v1/addons/hello-sidecar/routes/counter",
      headers,
    });
    expect(counter.json()).toEqual({ counter: 1 });
    process.kill(first, "SIGKILL");
    await waitFor(async () => (await stateOf(c, "hello-sidecar")).state === "restarting", 4000);
    await waitFor(async () => (await stateOf(c, "hello-sidecar")).state === "running", 4000);
    const second = await pidOf();
    expect(second).not.toBe(first);
    await c.app.inject({
      method: "PUT",
      url: "/api/v1/addons/hello-sidecar/enabled",
      headers,
      payload: { enabled: false },
    });
    expect(() => process.kill(second, 0)).toThrow();
  });
});
