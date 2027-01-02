// Das Addon als Ganzes über den öffentlichen Worker-Harness: Strategie `forecast` mit Verlauf aus dem
// Fake-Core, Ausblick und gelernte Ladeleistung im KV über `stop`
import {
  createWorkerHarness,
  FakeClock,
  testStrategyImage,
  waitFor,
  type WorkerHarness,
} from "@voltgate/sdk/testing";
import type { AddonHistoryQuery, HistorySeries } from "@voltgate/sdk/worker";
import { resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const ADDON = resolve(import.meta.dirname, "..");
const H = 3_600_000;
const QUARTER = 900_000;
/** Montag, 2026-01-12 00:00 Europe/Berlin */
const NOW = Date.parse("2026-01-12T00:00:00+01:00");
let harness: WorkerHarness | undefined;

afterEach(async () => {
  await harness?.stop();
  harness = undefined;
});

/** Haus 2000 W von 17 bis 22 Uhr Ortszeit, sonst 0 */
function history(query: AddonHistoryQuery): HistorySeries {
  const points = Array.from({ length: Math.round((query.to - query.from) / QUARTER) }, (_, i) => {
    const ts = query.from + i * QUARTER;
    const hour = new Date(ts + H).getUTCHours();
    const avg = hour >= 17 && hour < 22 ? 2000 : 0;
    return { ts, avg, min: null, max: null, energy: null };
  });
  const keys = query.key.split(",");
  return { resolution: "15m", series: keys.map((key) => ({ key, points })) };
}

/** Viele Verbraucher mit vollem Verlauf: zusammen weit über der Grenze einer RPC-Nachricht */
const MANY = Array.from({ length: 20 }, (_, i) => ({ id: `verbraucher-${i}` }));

function image(mode = "normal", power = 0, more: { id: string }[] = []) {
  const hourly = (value: (hour: number) => number) =>
    Array.from({ length: 24 }, (_, i) => ({
      ...{ start: NOW + i * H, end: NOW + (i + 1) * H, value: value(i) },
    }));
  return testStrategyImage({
    ts: NOW,
    tariff: hourly((hour) => (hour < 6 ? 10 : hour >= 17 && hour < 22 ? 40 : 25)),
    forecast: hourly(() => 0),
    nodes: [
      {
        id: "speicher",
        type: "storage",
        readings: {
          ...{ "battery@1/soc": 10, "battery@1/power": power, "battery@1/capacity": 10_000 },
          "battery.control@1/mode": mode,
        },
      },
      { id: "pv", type: "producer", readings: { "meter.power@1/power": 0 } },
      ...more,
    ],
  });
}

describe("strategy-battery/forecast im Worker-Harness", () => {
  it("lädt den Verlauf im Hintergrund, plant und liefert den Ausblick ohne Verstöße", async () => {
    harness = await createWorkerHarness(ADDON, { clock: new FakeClock(NOW), history });
    const forecast = harness.strategy("forecast");
    const first = await forecast.evaluate(image(), [{ node: "speicher" }], NOW);
    expect(first).toEqual([
      expect.objectContaining({
        value: "normal",
        reason: { key: "strategy-battery.forecast.reason.loading" },
      }),
    ]);
    const planned = await waitFor(async () => {
      const [directive] = await forecast.evaluate(image(), [{ node: "speicher" }], NOW);
      return directive?.reason.key === "strategy-battery.forecast.reason.planned" && directive;
    });
    expect(planned.reason.params).toEqual({ time: "02:45" });
    const outlook = await forecast.outlook(image(), { node: "speicher" }, NOW);
    expect(outlook.slots.length).toBeGreaterThan(0);
    expect(outlook.note?.key).toBe("strategy-battery.forecast.outlook.charge");
    expect(outlook.storage?.soc[0]?.ts).toBe(NOW);
    expect(outlook.storage?.nextChargeAt).toBe(NOW + 2.75 * H);
    expect(harness.problems).toEqual([]);
  });

  it("plant mit 30 vollen Tagen und 20 Verbrauchern über den Kanal mit der echten Grenze", async () => {
    harness = await createWorkerHarness(ADDON, { clock: new FakeClock(NOW), history });
    const forecast = harness.strategy("forecast");
    const target = { node: "speicher", config: { historyDays: 30 } };
    const plant = image("normal", 0, MANY);
    const planned = await waitFor(async () => {
      const [directive] = await forecast.evaluate(plant, [target], NOW);
      return directive?.reason.key !== "strategy-battery.forecast.reason.loading" && directive;
    });
    expect(planned.reason.key).toBe("strategy-battery.forecast.reason.planned");
    expect(harness.problems).toEqual([]);
  });

  it("meldet drei Strategien; Netzladen nach Preis und Schalten nach Ladestand ohne Verstöße", async () => {
    harness = await createWorkerHarness(ADDON, { clock: new FakeClock(NOW), history });
    const plant = testStrategyImage({
      ...{ ts: NOW, tariff: [{ start: NOW, end: NOW + H, value: 10 }] },
      nodes: [
        {
          id: "speicher",
          type: "storage",
          readings: { "battery@1/soc": 95, "battery.control@1/mode": "normal" },
        },
        { id: "heizstab" },
      ],
      consumers: [{ id: "heizstab", kind: "switch", power: 0 }],
    });
    const price = harness.strategy("battery");
    const charge = { node: "speicher", config: { priceLimit: 20, targetSoc: 100 } };
    expect(await price.evaluate(plant, [charge], NOW)).toEqual([
      expect.objectContaining({ kind: "battery-mode", value: "charge" }),
    ]);
    const soc = harness.strategy("socSwitch");
    expect(await soc.evaluate(plant, [{ node: "heizstab" }], NOW)).toEqual([
      expect.objectContaining({ target: "heizstab", kind: "force-on" }),
    ]);
    expect((await soc.outlook(plant, { node: "heizstab" }, NOW)).note?.key).toBe(
      "strategy-battery.outlook.soc",
    );
    expect(harness.problems).toEqual([]);
  });

  it("sichert die gelernte Ladeleistung beim Stoppen im KV", async () => {
    harness = await createWorkerHarness(ADDON, { clock: new FakeClock(NOW), history });
    const forecast = harness.strategy("forecast");
    for (let i = 0; i < 3; i++) {
      await forecast.evaluate(image("charge", -4000), [{ node: "speicher" }], NOW + i * 1000);
    }
    const stopped = harness;
    harness = undefined;
    await stopped.stop();
    expect(stopped.kv.get("chargePower")).toEqual({ speicher: { watts: 4000, samples: 3 } });
    expect(stopped.problems).toEqual([]);
  });
});
