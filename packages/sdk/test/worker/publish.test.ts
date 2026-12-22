import { resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  createTestDeviceContext,
  createWorkerHarness,
  FakeClock,
} from "../../src/testing/index.js";
import type { WorkerHarness } from "../../src/testing/index.js";

const HELLO = resolve(import.meta.dirname, "../../../../addons/hello-worker");
const MODULE = resolve(import.meta.dirname, "../fixtures/publish-ts-worker.ts");
let harness: WorkerHarness | undefined;

afterEach(async () => {
  await harness?.stop();
  harness = undefined;
});

describe("ctx.publish mit Zeitpunkt der Messung", () => {
  it("sendet ts aus den Optionen, sonst die Uhr; der Fake-Core begrenzt auf jetzt", async () => {
    harness = await createWorkerHarness(HELLO, { module: MODULE });
    const now = harness.clock.now();
    const plug = await harness.device("hello-plug");
    expect(plug.published.map(({ values, ts }) => [values.power, ts])).toEqual([
      [1, now],
      [2, now - 40_000],
      [3, now],
    ]);
    expect(harness.problems).toEqual([]);
  });

  it("createTestDeviceContext zeichnet ts je Meldung auf", () => {
    const clock = new FakeClock();
    const ctx = createTestDeviceContext({ clock });
    ctx.publish("switch@1", { on: true });
    ctx.publish("switch@1", { on: false }, { ts: clock.now() - 5000 });
    expect(ctx.published.map((entry) => entry.ts)).toEqual([clock.now(), clock.now() - 5000]);
  });
});
