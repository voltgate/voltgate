// Gemeinsame Anlage der Sicherheitstests mit dem Simulator: echter Core, echte Worker, Uhr im
// Zeitraffer (→ ADR-015, ADR-028)
import type { Clock } from "@voltgate/sdk";
import type { DatapointEntry } from "@voltgate/sdk/schema";
import { expect } from "vitest";
import { createClock } from "../../src/clock.js";
import { BUNDLED_DIR, setupAdmin, startTestCore, waitFor, type TestCore } from "../helpers.js";

/** Laufender Core des Tests; `stopCore` beendet ihn, auch vorzeitig */
let core: TestCore | undefined;

export async function stopCore(): Promise<void> {
  const running = core;
  core = undefined;
  await running?.stop();
}

/** Core im Zeitraffer; ein zweiter Aufruf nach `stopCore` ist ein Neustart */
export async function startCore(clock: Clock, dataDir?: string): Promise<TestCore> {
  core = await startTestCore({ bundledAddonsDir: BUNDLED_DIR }, {}, { clock, dataDir });
  return core;
}

/** Sommermittag; Zeitraffer 30: Takt 2 s = 67 ms, `holdAfterStale` 60 s = 2 s echt */
export const NOON = Date.UTC(2026, 5, 21, 10);

export async function scaledCore(clock: Clock = createClock(30, NOON), dataDir?: string) {
  const c = await startCore(clock, dataDir);
  const headers = {
    cookie: `voltgate_session=${await setupAdmin(c)}`,
    ...{ origin: "http://localhost:80", host: "localhost:80" },
  };
  const call = (method: "GET" | "POST" | "PUT", url: string, payload?: unknown) =>
    c.app.inject({ method, url, headers, payload: payload as object });
  const api = async <T>(method: "GET" | "POST" | "PUT", url: string, payload?: unknown) => {
    const response = await call(method, url, payload);
    expect(response.statusCode, response.body).toBeLessThan(300);
    return response.json<T>();
  };
  return { core: c, api, call };
}

export type Api = Awaited<ReturnType<typeof scaledCore>>["api"];

export const sim = (type: string, name: string, config = {}) => ({
  ...{ addon: "simulator", type, name },
  config,
});

/** Verbindung mit einem Gerät anlegen; liefert die Kennung der Verbindung */
export async function asset(api: Api, device: { name: string }, fn: string, switchable = false) {
  const body = { device, assets: [{ function: fn, name: device.name, switchable }] };
  type Created = { assets: { id: string; device: string }[] };
  const { assets } = await api<Created>("POST", "/api/v1/assets", body);
  return assets[0]?.device ?? "";
}

/** Netz, PV, Speicher (50 %), Wallbox und Tarif (5 ct) */
export async function plant(api: Api) {
  const prices = Array.from({ length: 24 }, () => 5);
  await api("POST", "/api/v1/devices", sim("sim-tariff", "Tarif", { prices }));
  return {
    grid: await asset(api, sim("sim-grid", "Netz"), "grid"),
    pv: await asset(api, sim("sim-pv", "PV", { kwp: 20 }), "producer"),
    battery: await asset(api, sim("sim-battery", "Speicher", { soc: 50 }), "storage", true),
    wallbox: await asset(api, sim("sim-charger", "Wallbox"), "consumer", true),
  };
}

/** `strategy-battery` lädt den Speicher aus dem Netz (Preis 5 < 10, Ziel 80 %) */
export async function gridCharging(api: Api) {
  await api("PUT", "/api/v1/addons/strategy-battery/enabled", { enabled: true, confirm: true });
  await api("PUT", "/api/v1/strategies/strategy-battery/battery/targets/speicher", {
    enabled: true,
    config: { priceLimit: 10, targetSoc: 80 },
  });
}

export async function datapoint(api: Api, device: string, capability: string, key: string) {
  const detail = await api<{ datapoints: DatapointEntry[] }>("GET", `/api/v1/devices/${device}`);
  return detail.datapoints.find((d) => d.capability === capability && d.key === key)?.value;
}

export const modeOf = (api: Api, battery: string) =>
  datapoint(api, battery, "battery.control@1", "mode");

/** Laufende Anlage: Speicher lädt aus dem Netz, Wallbox lädt mit Überschuss */
export async function running() {
  const ctx = await scaledCore();
  const ids = await plant(ctx.api);
  await ctx.api("PUT", "/api/v1/control/settings", { dryRun: false, cycleInterval: 2 });
  await gridCharging(ctx.api);
  await waitFor(async () => (await modeOf(ctx.api, ids.battery)) === "charge", 8000);
  await waitFor(
    async () => (await datapoint(ctx.api, ids.wallbox, "charger@1", "status")) === "charging",
    8000,
  );
  return { ...ctx, ids };
}
