// Verliert eine Verbindung beim neuen Test das Schalten, entzieht der Core die Erlaubnis; die
// Regelung schickt danach keinen Befehl mehr an das Gerät (sicherer Zustand ohne Schalten)
import type { ConsumerList } from "@voltgate/sdk/schema";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createClock } from "../../src/clock.js";
import { BUNDLED_DIR, setupAdmin, startTestCore, waitFor, type TestCore } from "../helpers.js";

let core: TestCore | undefined;

afterEach(async () => {
  await core?.stop();
  core = undefined;
});

/** Echte Uhr im Zeitraffer 10: Takt 2 s sind 0,2 s */
async function scaledCore() {
  core = await startTestCore({ bundledAddonsDir: BUNDLED_DIR }, {}, { clock: createClock(10) });
  const headers = {
    cookie: `voltgate_session=${await setupAdmin(core)}`,
    ...{ origin: "http://localhost:80", host: "localhost:80" },
  };
  const c = core;
  const api = async <T>(method: "GET" | "POST" | "PUT", url: string, payload?: unknown) => {
    const response = await c.app.inject({ method, url, headers, payload: payload as object });
    expect(response.statusCode, response.body).toBeLessThan(300);
    return response.json<T>();
  };
  return { core: c, api };
}

describe("Regelung nach Verlust der Schalt-Capability", () => {
  it("entzieht die Erlaubnis ohne Befehl und schaltet danach nicht mehr", async () => {
    const { core: c, api } = await scaledCore();
    const sim = (type: string, name: string) => ({ addon: "simulator", type, name, config: {} });
    const asset = (device: object, name: string, fn: string, switchable = false) => ({
      device,
      assets: [{ function: fn, name, switchable }],
    });
    await api("POST", "/api/v1/assets", asset(sim("sim-grid", "Netz"), "Netz", "grid"));
    await api("POST", "/api/v1/assets", asset(sim("sim-switch", "Plug"), "Plug", "consumer", true));
    await api("PUT", "/api/v1/control/settings", { dryRun: false, cycleInterval: 2 });
    await api("PUT", "/api/v1/consumers/plug/mode", { mode: "on" });
    const consumer = async () =>
      (await api<ConsumerList>("GET", "/api/v1/consumers")).consumers.find((x) => x.id === "plug");
    await waitFor(async () => (await consumer())?.on === true, 8000);

    const commands = vi.spyOn(c.ctx.devices, "command");
    await api("PUT", "/api/v1/devices/plug", { provides: ["meter.power@1"] });
    expect(await consumer()).toMatchObject({ mode: "off", kind: "meter", manual: null });
    const cycles = c.ctx.control.health().cycle.count;
    await waitFor(() => c.ctx.control.health().cycle.count > cycles + 3, 4000);
    expect(commands).not.toHaveBeenCalled();
    expect(c.logs.join("\n")).toMatch(/switching revoked.*asset=plug.*reason=capability-lost/);
  }, 20_000);
});
