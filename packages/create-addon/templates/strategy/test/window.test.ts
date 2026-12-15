// Die Strategie im Worker-Harness: Vorgaben je Uhrzeit, Config mit Defaults aus dem Manifest
import { createWorkerHarness, testStrategyImage, type WorkerHarness } from "@voltgate/sdk/testing";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";

const ADDON = fileURLToPath(new URL("..", import.meta.url));
const NS = "__ID__";
const TZ = "Europe/Berlin";
/** 2026-01-10 00:00 Ortszeit (UTC+1) */
const DAY = Date.parse("2026-01-10T00:00:00+01:00");
const HOUR = 3_600_000;
let harness: WorkerHarness | undefined;

afterEach(async () => {
  await harness?.stop();
  harness = undefined;
});

async function evaluate(now: number, config?: Record<string, string>) {
  harness ??= await createWorkerHarness(ADDON);
  const image = testStrategyImage({ ts: now, timezone: TZ, consumers: [{ id: "boiler" }] });
  return harness.strategy("window").evaluate(image, [{ node: "boiler", config }], now);
}

describe("Zeitfenster", () => {
  it("schaltet im Standardfenster 22:00–06:00 bis zum Ende ein", async () => {
    expect(await evaluate(DAY + 23 * HOUR)).toEqual([
      {
        target: "boiler",
        kind: "force-on",
        until: DAY + 30 * HOUR,
        reason: { key: `${NS}.reason.window`, params: { until: "06:00" } },
      },
    ]);
    expect(await evaluate(DAY + 2 * HOUR)).toEqual([
      expect.objectContaining({ until: DAY + 6 * HOUR }),
    ]);
  });

  it("gibt außerhalb des Fensters keine Vorgabe", async () => {
    expect(await evaluate(DAY + 12 * HOUR)).toEqual([]);
  });

  it("nutzt die Config des Ziels", async () => {
    const config = { from: "11:00", to: "13:30" };
    expect(await evaluate(DAY + 12 * HOUR, config)).toEqual([
      expect.objectContaining({ until: DAY + 13.5 * HOUR }),
    ]);
    expect(harness?.problems).toEqual([]);
  });
});
