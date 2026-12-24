// Das Addon als Ganzes über den öffentlichen Worker-Harness: Strategie, Route und KV über `stop`
import { createWorkerHarness, testStrategyImage, type WorkerHarness } from "@voltgate/sdk/testing";
import { resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const ADDON = resolve(import.meta.dirname, "..");
const HOUR = 3_600_000;
const JAN10 = Date.parse("2026-01-10T00:00:00+01:00");
let harness: WorkerHarness | undefined;

afterEach(async () => {
  await harness?.stop();
  harness = undefined;
});

function image(now: number) {
  const tariff = Array.from({ length: 24 }, (_, i) => ({
    start: JAN10 + i * HOUR,
    end: JAN10 + (i + 1) * HOUR,
    value: i === 12 ? 5 : 30,
  }));
  return testStrategyImage({
    ts: now,
    tariff,
    nodes: [{ id: "heizstab" }],
    consumers: [{ id: "heizstab", kind: "switch" }],
  });
}

describe("strategy-tariff im Worker-Harness", () => {
  it("plant Sollzeiten, liefert den Plan über die Route und sichert die Laufzeit im KV", async () => {
    harness = await createWorkerHarness(ADDON);
    const tariff = harness.strategy("tariff");
    const targets = [{ node: "heizstab", config: { dailyHours: 1, deadline: "18:00" } }];
    const now = JAN10 + 12 * HOUR;
    const directives = await tariff.evaluate(image(now), targets, now);
    expect(directives).toEqual([expect.objectContaining({ target: "heizstab", kind: "force-on" })]);
    const response = await harness.request("GET", "/plan/heizstab");
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ plan: { node: "heizstab", requiredMs: HOUR } });
    const stopped = harness;
    harness = undefined;
    await stopped.stop();
    expect(stopped.kv.size).toBeGreaterThan(0);
    expect(stopped.problems).toEqual([]);
  });

  it("Ausblick mit Entwurf: Sollzeit und Preisgrenze aus der Config, ohne evaluate", async () => {
    harness = await createWorkerHarness(ADDON);
    const now = JAN10 + 8 * HOUR;
    const draft = { node: "heizstab", config: { dailyHours: 1, deadline: "18:00", priceLimit: 6 } };
    const outlook = await harness.strategy("tariff").outlook(image(now), draft, now);
    expect(outlook).toMatchObject({
      deadline: JAN10 + 18 * HOUR,
      note: { key: "strategy-tariff.outlook.both", params: { limit: 6, hours: 1 } },
    });
    expect(outlook.slots.map((slot) => (slot.start - JAN10) / HOUR)).toEqual([
      12, 12.25, 12.5, 12.75, 12,
    ]);
    expect(harness.problems).toEqual([]);
  });
});
