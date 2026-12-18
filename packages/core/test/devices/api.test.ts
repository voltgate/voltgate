import type { DatapointEntry, DeviceInfo } from "@voltgate/sdk/schema";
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
  type TestCoreOptions,
} from "../helpers.js";

let core: TestCore | undefined;

afterEach(async () => {
  await core?.stop();
  core = undefined;
});

async function adminCore(options: TestCoreOptions = {}) {
  core = await startTestCore({ bundledAddonsDir: BUNDLED_DIR }, {}, options);
  const cookie = await setupAdmin(core);
  const headers = {
    cookie: `voltgate_session=${cookie}`,
    origin: "http://localhost:80",
    host: "localhost:80",
  };
  const api = (method: "GET" | "POST" | "PUT" | "DELETE", url: string, payload?: object) =>
    core!.app.inject({ method, url, headers, ...(payload ? { payload } : {}) });
  return { core, api };
}

type Api = Awaited<ReturnType<typeof adminCore>>["api"];

async function createDevice(api: Api, type: string, name: string, config: object = {}) {
  const response = await api("POST", "/api/v1/devices", { addon: "simulator", type, name, config });
  expect(response.statusCode, response.body).toBe(201);
  return response.json<DeviceInfo>();
}

/** Verbraucher mit „Schalten erlauben“ an einer bestehenden Verbindung */
async function allowSwitching(api: Api, id: string) {
  const assets = [{ function: "consumer", name: id, switchable: true }];
  const response = await api("POST", "/api/v1/assets", { device: { id }, assets });
  expect(response.statusCode, response.body).toBe(201);
}

async function datapoints(api: Api, id: string): Promise<DatapointEntry[]> {
  return (await api("GET", `/api/v1/devices/${id}`)).json().datapoints;
}

async function value(api: Api, id: string, capability: string, key: string) {
  const entry = (await datapoints(api, id)).find(
    (d) => d.capability === capability && d.key === key,
  );
  return entry;
}

describe("Geräte-API mit Simulator", () => {
  it("listet Gerätetypen und Capabilities; das erste Gerät aktiviert den Simulator", async () => {
    const { api } = await adminCore();
    const types = (await api("GET", "/api/v1/device-types")).json().types;
    expect(types.map((t: { type: string }) => t.type)).toEqual(
      expect.arrayContaining([
        "sim-grid",
        "sim-pv",
        "sim-battery",
        "sim-charger",
        "sim-switch",
        "sim-house",
      ]),
    );
    expect(types[0].addonEnabled).toBe(false);
    const capabilities = (await api("GET", "/api/v1/capabilities")).json().capabilities;
    expect(capabilities.map((c: { id: string }) => c.id)).toContain("charger.phases@1");

    const device = await createDevice(api, "sim-switch", "Trockner", { power: 1800 });
    expect(device).toMatchObject({ id: "trockner", provides: ["switch@1", "meter.power@1"] });
    expect((await api("GET", "/api/v1/addons/simulator")).json()).toMatchObject({
      enabled: true,
      status: { state: "running" },
    });
    await waitFor(async () => (await value(api, "trockner", "switch@1", "on"))?.value === false);
    expect((await api("GET", "/api/v1/devices")).json().devices[0].status).toEqual({
      state: "ok",
      message: null,
    });
    expect((await createDevice(api, "sim-switch", "Trockner")).id).toBe("trockner-2");
  });

  it("bestätigt einen Befehl erst mit dem gemeldeten Zustand", async () => {
    const { api } = await adminCore();
    await createDevice(api, "sim-switch", "Plug", { power: 1500 });
    const on = { capability: "switch@1", name: "set", args: { on: true } };
    // Ohne „Schalten erlauben“ kein Befehl, auch nicht über die API
    const refused = await api("POST", "/api/v1/devices/plug/commands", on);
    expect(refused.statusCode).toBe(409);
    expect(refused.json()).toMatchObject({
      code: "switching-not-allowed",
      details: { device: "plug", capability: "switch@1" },
    });
    await allowSwitching(api, "plug");
    const command = await api("POST", "/api/v1/devices/plug/commands", on);
    expect(command.statusCode, command.body).toBe(200);
    expect(command.json().confirmed).toBe(true);
    expect((await value(api, "plug", "switch@1", "on"))?.value).toBe(true);
    await waitFor(async () => (await value(api, "plug", "meter.power@1", "power"))?.value === 1500);
    const invalid = await api("POST", "/api/v1/devices/plug/commands", {
      capability: "switch@1",
      name: "set",
      args: { on: 1 },
    });
    expect(invalid.json()).toMatchObject({ code: "command-invalid" });
  });

  it("prüft die Config, maskiert sie und testet ohne zu speichern", async () => {
    const { api } = await adminCore();
    const invalid = await api("POST", "/api/v1/devices", {
      addon: "simulator",
      type: "sim-pv",
      name: "PV",
      config: { kwp: 500 },
    });
    expect(invalid.statusCode).toBe(422);
    expect(invalid.json()).toMatchObject({
      code: "settings-invalid",
      details: { fields: { kwp: { code: "max" } } },
    });
    const ok = await api("POST", "/api/v1/devices/test", {
      addon: "simulator",
      type: "sim-pv",
      config: {},
    });
    expect(ok.json()).toEqual({ ok: true, message: { key: "simulator.test.ok" } });
    const failing = await api("POST", "/api/v1/devices/test", {
      addon: "simulator",
      type: "sim-pv",
      config: { fault: "timeout" },
    });
    expect(failing.json()).toMatchObject({ ok: false, message: { key: "simulator.test.timeout" } });
    expect((await api("GET", "/api/v1/devices")).json().devices).toEqual([]);
    await createDevice(api, "sim-pv", "Dach", { kwp: 8 });
    expect((await api("GET", "/api/v1/devices/dach/config")).json().values).toMatchObject({
      kwp: 8,
      profile: "scenario",
    });
  });

  it("geht auf stale, wenn ein Gerät nichts mehr meldet, und auf error bei Fehlerstatus", async () => {
    const { api, core } = await adminCore();
    await createDevice(api, "sim-house", "Haus");
    await waitFor(
      async () => (await value(api, "haus", "meter.power@1", "power"))?.quality === "good",
    );
    expect(
      (await api("PUT", "/api/v1/devices/haus", { config: { fault: "stale" } })).statusCode,
    ).toBe(200);
    await advance(core, 31_000);
    expect((await value(api, "haus", "meter.power@1", "power"))?.quality).toBe("stale");
    await api("PUT", "/api/v1/devices/haus", { config: { fault: "timeout" } });
    await waitFor(
      async () => (await value(api, "haus", "meter.power@1", "power"))?.quality === "error",
    );
    expect((await api("GET", "/api/v1/devices/haus")).json().device.status).toEqual({
      state: "error",
      message: "simulator.error.timeout",
    });
  });

  it("verweigert das Löschen eines Addons mit Geräten und löscht Geräte", async () => {
    const { api } = await adminCore();
    await createDevice(api, "sim-grid", "Netz");
    const refused = await api("DELETE", "/api/v1/addons/simulator");
    expect(refused.statusCode).toBe(409);
    expect(refused.json()).toMatchObject({
      code: "addon-has-devices",
      details: { devices: ["netz"] },
    });
    expect((await api("DELETE", "/api/v1/devices/netz")).statusCode).toBe(200);
    expect((await api("GET", "/api/v1/devices/netz")).statusCode).toBe(404);
    expect((await api("DELETE", "/api/v1/addons/simulator")).statusCode).toBe(200);
  });

  it("meldet Datenpunkte über WS mit Filter: erst Snapshot, dann Änderungen", async () => {
    const { api, core } = await adminCore();
    await createDevice(api, "sim-switch", "A");
    await createDevice(api, "sim-switch", "B");
    await allowSwitching(api, "a");
    await allowSwitching(api, "b");
    await waitFor(async () => (await datapoints(api, "b")).length === 3);
    const received: unknown[] = [];
    const unsubscribe = core.ctx.events.subscribe("datapoints", (p) => received.push(p), {
      device: "b",
    });
    const snapshot = received[0] as { datapoints: DatapointEntry[] };
    expect(new Set(snapshot.datapoints.map((d) => d.device))).toEqual(new Set(["b"]));
    await api("POST", "/api/v1/devices/a/commands", {
      capability: "switch@1",
      name: "set",
      args: { on: true },
    });
    await api("POST", "/api/v1/devices/b/commands", {
      capability: "switch@1",
      name: "set",
      args: { on: true },
    });
    const changes = received.slice(1) as { datapoints: DatapointEntry[] }[];
    expect(changes.flatMap((c) => c.datapoints).every((d) => d.device === "b")).toBe(true);
    expect(changes.flatMap((c) => c.datapoints)).toContainEqual(
      expect.objectContaining({ key: "on", value: true }),
    );
    unsubscribe();
  });
});

describe("Gerät bei Worker-Absturz", () => {
  it("geht auf error und wird nach dem Neustart neu konfiguriert", async () => {
    // Zeitraffer 10: Watchdog-Grenze 20 s = 2 s echt
    const { api } = await adminCore({ clock: createClock(10) });
    const zip = Buffer.from(zipAddon(HELLO_DIST));
    await core!.app.inject({
      method: "POST",
      url: "/api/v1/addons",
      headers: { ...(await headersOf(api)), "content-type": "application/zip" },
      payload: zip,
    });
    await api("PUT", "/api/v1/addons/hello-worker/enabled", { enabled: true, confirm: true });
    const created = await api("POST", "/api/v1/devices", {
      addon: "hello-worker",
      type: "hello-switch",
      name: "Hallo",
      config: {},
    });
    expect(created.statusCode, created.body).toBe(201);
    await allowSwitching(api, "hallo");
    await api("POST", "/api/v1/devices/hallo/commands", {
      capability: "switch@1",
      name: "set",
      args: { on: true },
    });
    void api("POST", "/api/v1/addons/hello-worker/routes/hang");
    await waitFor(
      async () => (await value(api, "hallo", "switch@1", "on"))?.quality === "error",
      10_000,
    );
    expect((await api("GET", "/api/v1/devices/hallo")).json().device.status.state).toBe("offline");
    // Nach dem Neustart konfiguriert der Core das Gerät neu; es meldet seinen Anfangszustand
    await waitFor(async () => {
      const on = await value(api, "hallo", "switch@1", "on");
      return on?.quality === "good" && on.value === false;
    }, 10_000);
  }, 20_000);
});

/** FakeClock in Schritten von 4 s; dazwischen beantworten die Worker den Heartbeat */
async function advance(c: TestCore, ms: number): Promise<void> {
  for (let done = 0; done < ms; done += 4000) {
    c.clock.advance(Math.min(4000, ms - done));
    await new Promise((resolve) => setTimeout(resolve, 30));
  }
}

/** Header der Admin-Sitzung aus einer Anfrage von `api` */
async function headersOf(api: Api): Promise<Record<string, string>> {
  const response = await api("GET", "/api/v1/system/info");
  const headers = response.raw.req.headers as Record<string, string>;
  return { cookie: headers.cookie ?? "", origin: headers.origin ?? "", host: headers.host ?? "" };
}
