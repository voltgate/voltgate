// Das Addon als Ganzes im Worker-Harness gegen das Fake-Gerät: Werte, Befehle, Fehler, Test
import { createWorkerHarness, waitFor, type WorkerHarness } from "@voltgate/sdk/testing";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { startFakePlug, type FakePlug } from "./fake-device.js";

const ADDON = fileURLToPath(new URL("..", import.meta.url));
const NS = "__ID__";
const TYPE = `${NS}-switch`;
let harness: WorkerHarness | undefined;
let plug: FakePlug | undefined;

afterEach(async () => {
  await harness?.stop();
  await plug?.close();
  harness = plug = undefined;
});

async function start() {
  plug = await startFakePlug();
  harness = await createWorkerHarness(ADDON);
  const device = await harness.device(TYPE, { host: plug.host, port: plug.port });
  await waitFor(() => device.status);
  return { device, plug, harness };
}

describe(TYPE, () => {
  it("meldet Zustand und Leistung", async () => {
    const { device, harness } = await start();
    expect(device.status).toEqual({ state: "ok", message: null });
    expect(device.values("switch@1")).toEqual({ on: false });
    expect(device.values("meter.power@1")).toEqual({ power: 0, energyImport: 5000 });
    expect(harness.problems).toEqual([]);
  });

  it("schaltet ein und bestätigt den neuen Zustand sofort", async () => {
    const { device, plug } = await start();
    await device.command("switch@1", "set", { on: true });
    expect(plug.state.on).toBe(true);
    expect(device.values("switch@1")).toEqual({ on: true });
    expect(device.values("meter.power@1")).toMatchObject({ power: 1200 });
  });

  it("fragt alle 5 s ab und meldet einen Ausfall als Fehler", async () => {
    const { device, plug, harness } = await start();
    await plug.close();
    await harness.clock.advanceAsync(5000);
    await waitFor(() => device.status?.state === "error");
    expect(device.status?.message).toMatch(/fetch failed|ECONNREFUSED/);
  });

  it("prüft die Config wie der Core und testet die Verbindung", async () => {
    const { plug, harness } = await start();
    await expect(harness.device(TYPE, {})).rejects.toMatchObject({
      code: "settings-invalid",
    });
    const result = await harness.test(TYPE, { host: plug.host, port: plug.port });
    expect(result).toEqual({
      ok: true,
      message: { key: `${NS}.test.ok`, params: { power: 0 } },
      provides: ["switch@1", "meter.power@1"],
      model: "Example Plug",
    });
    expect(harness.problems).toEqual([]);
  });
});
