// Grenzen der Stromkreise und sicherer Zustand mit dem Simulator (→ ADR-015); eigene Datei, damit sie
// neben `safety-simulator.test.ts` läuft
import type { Asset } from "@voltgate/sdk/schema";
import { afterEach, describe, expect, it, vi } from "vitest";
import { waitFor, type TestCore } from "../helpers.js";
import { asset, datapoint, running, scaledCore, sim, stopCore, type Api } from "./simulator.js";

afterEach(stopCore);

describe("Sicherheit mit dem Simulator: Stromkreisgrenzen", () => {
  it("zu niedrige Nennleistung im Modus „An“: genau ein „aus“, kein erneutes „an“", async () => {
    const { core: c, api, call } = await scaledCore();
    await asset(api, sim("sim-grid", "Netz"), "grid");
    const circuit = { name: "Keller", parent: null, maxCurrent: null, maxPower: 2000, meter: null };
    const created = await call("POST", "/api/v1/house/circuits", circuit);
    expect(created.statusCode, created.body).toBe(201);
    const { assets } = await api<{ assets: { device: string }[] }>("POST", "/api/v1/assets", {
      device: sim("sim-switch", "Plug", { power: 3000 }),
      assets: [{ function: "consumer", name: "Plug", switchable: true, circuit: "keller" }],
    });
    const plug = assets[0]?.device;
    await api("PUT", "/api/v1/consumers/plug", { settings: { nominalPower: 1000 } });
    await api("PUT", "/api/v1/consumers/plug/mode", { mode: "on" });
    const commands = vi.spyOn(c.ctx.devices, "command");
    const sent = () =>
      commands.mock.calls.filter(([device]) => device === plug).map(([, body]) => body.args.on);
    await api("PUT", "/api/v1/control/settings", { dryRun: false, cycleInterval: 2 });
    await waitFor(() => sent().includes(false), 10_000);
    // Länger als die Sperre von 5 min (10 s echt)
    const offAt = c.ctx.clock.now();
    await waitFor(() => c.ctx.clock.now() > offAt + 330_000, 15_000);
    expect(sent()).toEqual([true, false]);
    expect(c.logs.join("\n")).toMatch(/circuit limit exceeded.*consumer=plug.*node=keller/);
  }, 40_000);

  /** Netzzähler ausgefallen, sicherer Zustand erreicht */
  async function safe(c: TestCore, api: Api, grid: string) {
    await api("POST", `/api/v1/addons/simulator/routes/fault/${grid}`, { fault: "stale" });
    await waitFor(() => {
      const [entry] = c.ctx.control.decisions({});
      return entry?.decisions[0]?.reason.key === "core.reason.safeState";
    }, 10_000);
  }

  it("Netzzähler fällt aus: ein Unterkreis mit eigenem Zähler über der Grenze schaltet aus", async () => {
    const { core: c, api, call } = await scaledCore();
    const grid = await asset(api, sim("sim-grid", "Netz"), "grid");
    await asset(api, sim("sim-house", "Zähler", { baseLoad: 3000 }), "measurement");
    const { assets: all } = await api<{ assets: Asset[] }>("GET", "/api/v1/assets");
    const meter = all.find((each) => each.function === "measurement")?.id;
    const circuit = { name: "Keller", parent: null, maxCurrent: null, meter };
    const created = await call("POST", "/api/v1/house/circuits", { ...circuit, maxPower: 20_000 });
    expect(created.statusCode, created.body).toBe(201);
    const { assets } = await api<{ assets: { device: string }[] }>("POST", "/api/v1/assets", {
      device: sim("sim-switch", "Plug", { power: 1000 }),
      assets: [{ function: "consumer", name: "Plug", switchable: true, circuit: "keller" }],
    });
    const plug = assets[0]?.device ?? "";
    const settings = { nominalPower: 1000, safeState: "hold" };
    await api("PUT", "/api/v1/consumers/plug", { settings });
    await api("PUT", "/api/v1/consumers/plug/mode", { mode: "on" });
    await api("PUT", "/api/v1/control/settings", { dryRun: false, cycleInterval: 2 });
    const isOn = () => datapoint(api, plug, "switch@1", "on");
    await waitFor(async () => (await isOn()) === true, 8000);
    await api("PUT", "/api/v1/consumers/plug/mode", { mode: "smart" });
    await safe(c, api, grid);
    expect(await isOn()).toBe(true);
    await api("PUT", "/api/v1/house/circuits/keller", { ...circuit, maxPower: 500 });
    await waitFor(async () => (await isOn()) === false, 8000);
    expect(c.logs.join("\n")).toMatch(
      /circuit limit exceeded.*consumer=plug.*node=keller.*mode=smart/,
    );
  }, 40_000);

  it("Netzzähler fällt aus: eine Wallbox mit gespeichertem „An“ pausiert", async () => {
    const { core: c, api, ids } = await running();
    c.ctx.control.store.saveConsumerSettings("wallbox", { safeState: "on" });
    await api("POST", `/api/v1/addons/simulator/routes/fault/${ids.grid}`, { fault: "stale" });
    const enabled = () => datapoint(api, ids.wallbox, "charger@1", "enabled");
    await waitFor(async () => (await enabled()) === false, 10_000);
    const [entry] = c.ctx.control.decisions({ consumer: "wallbox" });
    expect(entry?.decisions[0]?.reason.key).toBe("core.reason.safeState");
  }, 30_000);
});
