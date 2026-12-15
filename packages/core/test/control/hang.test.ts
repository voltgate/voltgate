import type { ConsumerList, DatapointEntry, DeviceInfo } from "@voltgate/sdk/schema";
import { afterEach, describe, expect, it } from "vitest";
import { createClock } from "../../src/clock.js";
import {
  BUNDLED_DIR,
  HELLO_DIST,
  setupAdmin,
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

/** Echte Uhr im Zeitraffer 10: Takt 2 s sind 0,2 s, der Watchdog (20 s) greift nach 2 s */
async function scaledCore() {
  core = await startTestCore({ bundledAddonsDir: BUNDLED_DIR }, {}, { clock: createClock(10) });
  const cookie = await setupAdmin(core);
  const headers = {
    cookie: `voltgate_session=${cookie}`,
    origin: "http://localhost:80",
    host: "localhost:80",
  };
  const c = core;
  const api = async <T>(method: "GET" | "POST" | "PUT", url: string, payload?: unknown) => {
    const response = await c.app.inject({ method, url, headers, payload: payload as object });
    expect(response.statusCode, response.body).toBeLessThan(300);
    return response.json<T>();
  };
  return { core: c, api, headers };
}

type Api = Awaited<ReturnType<typeof scaledCore>>["api"];

async function installHello(c: TestCore, headers: Record<string, string>, api: Api) {
  await c.app.inject({
    method: "POST",
    url: "/api/v1/addons",
    headers: { ...headers, "content-type": "application/zip" },
    payload: Buffer.from(zipAddon(HELLO_DIST)),
  });
  await api("PUT", "/api/v1/addons/hello-worker/enabled", { enabled: true, confirm: true });
}

async function device(api: Api, addon: string, type: string, name: string) {
  return (await api<DeviceInfo>("POST", "/api/v1/devices", { addon, type, name, config: {} })).id;
}

/** Netzzähler (Simulator) und eine Steckdose aus `hello-worker` im Modus „An“ */
async function plant(api: Api) {
  const grid = await device(api, "simulator", "sim-grid", "Zähler");
  const plug = await device(api, "hello-worker", "hello-switch", "Steckdose");
  const node = { settings: {}, parent: "netz" };
  const nodes = [
    { ...node, id: "netz", type: "grid", name: "Netz", parent: null, device: grid },
    { ...node, id: "plug", type: "consumer", name: "Steckdose", device: plug },
  ];
  await api("PUT", "/api/v1/site", {
    version: 0,
    nodes: nodes.map((n) => ({
      ...n,
      capability: n.type === "grid" ? "meter.power@1" : "switch@1",
    })),
  });
  await api("PUT", "/api/v1/control/settings", { dryRun: false, cycleInterval: 2 });
  await api("PUT", "/api/v1/consumers/plug/mode", { mode: "on" });
  return plug;
}

describe("Regelung mit hängendem Geräte-Worker", () => {
  it("läuft weiter, hält den Verbraucher an und regelt nach dem Neustart wieder", async () => {
    const { core: c, api, headers } = await scaledCore();
    await installHello(c, headers, api);
    const plug = await plant(api);
    const status = async () =>
      (await api<ConsumerList>("GET", "/api/v1/consumers")).consumers.find((x) => x.id === "plug");
    const isOn = async () => {
      const detail = await api<{ datapoints: DatapointEntry[] }>("GET", `/api/v1/devices/${plug}`);
      return detail.datapoints.find((d) => d.key === "on");
    };
    await waitFor(async () => (await isOn())?.value === true, 8000);

    // Der Worker hängt: Der Zyklus läuft weiter, der Watchdog beendet ihn nach 20 s (2 s echt).
    // Mit `mode=crash` schlägt der Neustart fehl, die Datenpunkte bleiben `error`.
    const settings = "/api/v1/addons/hello-worker/settings";
    await api("PUT", settings, { values: { mode: "crash" } });
    const cycles = c.ctx.control.health().cycle.count;
    void c.app.inject({ method: "POST", url: "/api/v1/addons/hello-worker/routes/hang", headers });
    await waitFor(() => c.ctx.control.health().cycle.count > cycles + 3, 4000);
    await waitFor(async () => (await isOn())?.quality === "error", 8000);
    await waitFor(async () => (await status())?.reason?.key === "core.reason.unreachable", 4000);
    expect((await status())?.reachable).toBe(false);

    // Neustart gelingt: Die Steckdose startet aus, die Regelung schaltet sie wieder ein
    await api("PUT", settings, { values: { mode: "normal" } });
    await waitFor(async () => (await isOn())?.quality === "good", 10_000);
    await waitFor(async () => (await isOn())?.value === true, 8000);
    // Die Begründung folgt mit dem nächsten Zyklus (unter Last kann der Wert schneller sein)
    await waitFor(async () => (await status())?.reason?.key === "core.reason.modeOn", 4000);
    expect(c.logs.join("\n")).not.toMatch(/manual switch/);
  }, 30_000);
});
