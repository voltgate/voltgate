import type { DatapointEntry, DeviceInfo } from "@voltgate/sdk/schema";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createClock } from "../../src/clock.js";
import type { ConfigFile } from "../../src/config.js";
import {
  BUNDLED_DIR,
  HELLO_DIST,
  setupAdmin,
  startTestCore,
  waitFor,
  zipAddon,
  type TestCore,
  type TestCoreOptions,
  userSession,
} from "../helpers.js";

let core: TestCore | undefined;

afterEach(async () => {
  await core?.stop();
  core = undefined;
});

async function adminCore(options: TestCoreOptions & { file?: ConfigFile } = {}) {
  core = await startTestCore({ bundledAddonsDir: BUNDLED_DIR, ...options.file }, {}, options);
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
    const typeOf = (type: string) => types.find((each: { type: string }) => each.type === type);
    expect(typeOf("sim-ess").assets).toEqual(["storage", "producer"]);
    expect(typeOf("sim-switch")).not.toHaveProperty("assets");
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
    expect(ok.json()).toEqual({
      ok: true,
      message: { key: "simulator.test.ok" },
      provides: ["meter.power@1"],
      model: "Simulator",
      identity: "SIM-PV-0001",
    });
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

describe("Log der Befehle", () => {
  const on = { capability: "switch@1", name: "set", args: { on: true } };
  const lines = (pattern: RegExp) => core!.logs.filter((line) => pattern.test(line));

  it("loggt gesendet, bestätigt und fehlgeschlagen mit source=api und by", async () => {
    const { api } = await adminCore({ file: { logLevel: "debug" } });
    await createDevice(api, "sim-switch", "Plug", { power: 1500 });
    const refused = await api("POST", "/api/v1/devices/plug/commands", on);
    expect(refused.statusCode).toBe(409);
    expect(lines(/msg="command failed"/)).toEqual([
      expect.stringMatching(
        /device=plug capability=switch@1 name=set on=true source=api by=admin code=switching-not-allowed error=/,
      ),
    ]);
    await allowSwitching(api, "plug");
    expect((await api("POST", "/api/v1/devices/plug/commands", on)).statusCode).toBe(200);
    expect(lines(/msg="command sent"/).at(-1)).toMatch(
      /level=debug .*device=plug capability=switch@1 name=set on=true source=api by=admin$/,
    );
    expect(lines(/msg="command confirmed"/)).toEqual([
      expect.stringMatching(/level=info .*device=plug .*on=true ms=\d+ source=api by=admin$/),
    ]);
  });

  it("loggt Fehler vor dem Senden (Gerät deaktiviert) und by=token:<id>", async () => {
    const { api } = await adminCore();
    await createDevice(api, "sim-switch", "Plug", { power: 1500 });
    await allowSwitching(api, "plug");
    const created = await api("POST", "/api/v1/auth/tokens", { name: "HA", scope: "control" });
    const { token } = created.json<{ token: string }>();
    const [{ id }] = (await api("GET", "/api/v1/auth/tokens")).json().tokens;
    expect((await api("PUT", "/api/v1/devices/plug", { enabled: false })).statusCode).toBe(200);
    const response = await core!.app.inject({
      ...{ method: "POST", url: "/api/v1/devices/plug/commands", payload: on },
      headers: { authorization: `Bearer ${token}` },
    });
    expect(response.json()).toMatchObject({ code: "device-disabled" });
    expect(lines(/msg="command failed"/).at(-1)).toMatch(
      new RegExp(`source=api by=token:${id} code=device-disabled error=`),
    );
    expect(lines(/msg="command sent"/)).toEqual([]);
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

/** Admin-Core mit laufendem `hello-worker` (Typ `hello-plug`) */
async function helloCore() {
  const ctx = await adminCore();
  await core!.app.inject({
    method: "POST",
    url: "/api/v1/addons",
    headers: { ...(await headersOf(ctx.api)), "content-type": "application/zip" },
    payload: Buffer.from(zipAddon(HELLO_DIST)),
  });
  await ctx.api("PUT", "/api/v1/addons/hello-worker/enabled", { enabled: true, confirm: true });
  return ctx;
}

const plugTest = (config: object) => ({ addon: "hello-worker", type: "hello-plug", config });
const plugBody = (name: string, extra: object = {}) => ({
  ...{ addon: "hello-worker", type: "hello-plug", name, config: {} },
  ...extra,
});

describe("Erkennung beim Verbindungstest", () => {
  it("liefert provides und model und verwirft Ergebnisse außerhalb des Typs", async () => {
    const { api } = await helloCore();
    const test = async (config: object) =>
      (await api("POST", "/api/v1/devices/test", plugTest(config))).json();
    expect(await test({ meter: false })).toMatchObject({
      ok: true,
      provides: ["switch@1"],
      model: "Hello Plug",
    });
    expect(await test({ answer: "foreign" })).toEqual({
      ok: false,
      message: { key: "core.test.providesInvalid", params: { capability: "battery@1" } },
    });
    expect(await test({ answer: "long-model" })).toEqual({
      ok: false,
      message: { key: "core.test.resultInvalid" },
    });
    expect(await test({ switch: false })).toMatchObject({
      ok: false,
      message: { key: "core.test.providesInvalid" },
    });
    expect(core!.logs.some((line) => line.includes('msg="device test result invalid"'))).toBe(true);
  });

  it("speichert erkannte provides und model und prüft sie gegen den Typ", async () => {
    const { api } = await helloCore();
    const detected = plugBody("Truhe", { provides: ["switch@1"], model: "Hello Plug" });
    const created = await api("POST", "/api/v1/devices", detected);
    expect(created.statusCode, created.body).toBe(201);
    expect(created.json()).toMatchObject({ provides: ["switch@1"], model: "Hello Plug" });
    expect((await api("GET", "/api/v1/devices/truhe")).json().device.provides).toEqual([
      "switch@1",
    ]);
    const foreign = await api(
      "POST",
      "/api/v1/devices",
      plugBody("A", { provides: ["battery@1"] }),
    );
    expect(foreign.statusCode).toBe(422);
    expect(foreign.json()).toMatchObject({
      code: "provides-invalid",
      details: { capability: "battery@1" },
    });
    const empty = await api("POST", "/api/v1/devices", plugBody("B", { provides: [] }));
    expect(empty.json()).toMatchObject({ code: "provides-invalid", details: { capability: "" } });
    const plain = (await api("POST", "/api/v1/devices", plugBody("Ohne"))).json<DeviceInfo>();
    expect(plain).toMatchObject({ provides: ["switch@1", "meter.power@1"], model: null });
    expect(core!.logs.some((l) => l.includes("provides=switch@1") && l.includes("truhe"))).toBe(
      true,
    );
  });

  it("lehnt einen ersetzten Typ (replaces) beim Anlegen ab", async () => {
    const { api } = await helloCore();
    const body = { ...plugBody("Alt"), type: "hello-meter" };
    const response = await api("POST", "/api/v1/devices", body);
    expect(response.statusCode).toBe(404);
    expect(response.json()).toMatchObject({ code: "device-type-unknown" });
  });

  it("übergibt dem Worker die wirksamen provides", async () => {
    const { api } = await helloCore();
    await api("POST", "/api/v1/devices", plugBody("Truhe", { provides: ["meter.power@1"] }));
    await waitFor(
      async () =>
        (await api("GET", "/api/v1/addons/hello-worker/routes/plug/truhe")).json().provides !==
        null,
      5000,
    );
    const plug = await api("GET", "/api/v1/addons/hello-worker/routes/plug/truhe");
    expect(plug.json()).toEqual({ provides: ["meter.power@1"] });
    await waitFor(async () => (await value(api, "truhe", "meter.power@1", "power")) !== undefined);
    expect(await value(api, "truhe", "switch@1", "on")).toBeUndefined();
  });

  it("verlangt einen Admin", async () => {
    const { api } = await helloCore();
    const anonymous = await core!.app.inject({
      method: "POST",
      url: "/api/v1/devices",
      headers: { origin: "http://localhost:80", host: "localhost:80" },
      payload: plugBody("X", { provides: ["switch@1"] }),
    });
    expect(anonymous.statusCode).toBe(401);
    const { cookie } = userSession(core!);
    const user = await core!.app.inject({
      method: "POST",
      url: "/api/v1/devices",
      headers: {
        cookie: `voltgate_session=${cookie}`,
        origin: "http://localhost:80",
        host: "localhost:80",
      },
      payload: plugBody("X", { provides: ["switch@1"] }),
    });
    expect(user.statusCode).toBe(403);
    expect((await api("GET", "/api/v1/devices")).json().devices).toEqual([]);
  });
});

describe("Neuer Test bei „Verbindung bearbeiten“", () => {
  async function plug(api: Api, switchable = true) {
    const device = { addon: "simulator", type: "sim-switch", name: "Plug", config: {} };
    const assets = [{ function: "consumer", name: "Trockner", switchable }];
    const created = await api("POST", "/api/v1/assets", { device, assets });
    expect(created.statusCode, created.body).toBe(201);
  }

  it("Schalten fällt weg: Erlaubnis entzogen, Modus „Aus“, Handschaltung gelöscht, kein Befehl", async () => {
    const { api } = await adminCore();
    await plug(api);
    await api("PUT", "/api/v1/consumers/trockner/mode", { mode: "on" });
    core!.ctx.control.store.setManual("trockner", { mode: "on", since: 1, until: null });
    const commands = vi.spyOn(core!.ctx.devices, "command");
    const body = { provides: ["meter.power@1"], model: "Plug ohne Relais" };
    const changed = await api("PUT", "/api/v1/devices/plug", body);
    expect(changed.statusCode, changed.body).toBe(200);
    expect(changed.json()).toMatchObject({
      provides: ["meter.power@1"],
      model: "Plug ohne Relais",
    });
    expect((await api("GET", "/api/v1/assets/trockner")).json()).toMatchObject({
      switchable: false,
      capability: "meter.power@1",
    });
    const consumer = (await api("GET", "/api/v1/consumers")).json().consumers[0];
    expect(consumer).toMatchObject({ id: "trockner", mode: "off", manual: null, kind: "meter" });
    expect(commands).not.toHaveBeenCalled();
    const node = (await api("GET", "/api/v1/site"))
      .json()
      .nodes.find((each: { id: string }) => each.id === "trockner");
    expect(node).toMatchObject({ type: "consumer", capability: "meter.power@1" });
    expect(core!.logs.join("\n")).toMatch(/device changed.*provides=meter.power@1/);
  });

  it("Funktion passt nicht mehr: 409 capability-missing, nichts geändert", async () => {
    const { api } = await adminCore();
    const device = { addon: "simulator", type: "sim-ess", name: "ESS", config: {} };
    const assets = [
      { function: "producer", name: "PV" },
      { function: "storage", name: "Speicher" },
    ];
    expect((await api("POST", "/api/v1/assets", { device, assets })).statusCode).toBe(201);
    const response = await api("PUT", "/api/v1/devices/ess", { provides: ["meter.power@1"] });
    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({
      code: "capability-missing",
      details: { assets: "speicher" },
    });
    const info = (await api("GET", "/api/v1/devices/ess")).json().device;
    expect(info.provides).toContain("battery@1");
    expect((await api("GET", "/api/v1/assets/speicher")).json().capability).toBe("battery@1");
  });

  it("ungültige Config oder provides: 422, die Erlaubnis bleibt", async () => {
    const { api } = await adminCore();
    await plug(api);
    const foreign = await api("PUT", "/api/v1/devices/plug", { provides: ["battery@1"] });
    expect(foreign.json()).toMatchObject({ code: "provides-invalid" });
    const invalid = await api("PUT", "/api/v1/devices/plug", {
      provides: ["meter.power@1"],
      config: { power: -5 },
    });
    expect(invalid.statusCode).toBe(422);
    expect((await api("GET", "/api/v1/assets/trockner")).json().switchable).toBe(true);
  });

  it("ohne provides bleibt der Wert; mehr provides ändern die Erlaubnis nicht", async () => {
    const { api } = await adminCore();
    await plug(api, false);
    await api("PUT", "/api/v1/devices/plug", { provides: ["meter.power@1"] });
    const renamed = await api("PUT", "/api/v1/devices/plug", { name: "Steckdose" });
    expect(renamed.json()).toMatchObject({ name: "Steckdose", provides: ["meter.power@1"] });
    const more = await api("PUT", "/api/v1/devices/plug", {
      provides: ["switch@1", "meter.power@1"],
    });
    expect(more.json().provides).toEqual(["switch@1", "meter.power@1"]);
    expect((await api("GET", "/api/v1/assets/trockner")).json().switchable).toBe(false);
  });

  it("verlangt einen Admin", async () => {
    const { api } = await adminCore();
    await plug(api);
    const put = (headers: Record<string, string>) =>
      core!.app.inject({
        method: "PUT",
        url: "/api/v1/devices/plug",
        headers: { origin: "http://localhost:80", host: "localhost:80", ...headers },
        payload: { provides: ["meter.power@1"] },
      });
    expect((await put({})).statusCode).toBe(401);
    const { cookie } = userSession(core!);
    expect((await put({ cookie: `voltgate_session=${cookie}` })).statusCode).toBe(403);
    expect((await api("GET", "/api/v1/assets/trockner")).json().switchable).toBe(true);
  });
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

describe("Phasenwechsel der Wallbox über die API", () => {
  const command = (name: string, args: object) => ({
    capability: name === "setPhases" ? "charger.phases@1" : "charger@1",
    name,
    args,
  });

  it("schaltet die Phasen nur stromlos um (409 `charger-busy`)", async () => {
    const { core: c, api } = await adminCore();
    await createDevice(api, "sim-charger", "Wallbox", { connected: true });
    await allowSwitching(api, "wallbox");
    const status = async () => (await value(api, "wallbox", "charger@1", "status"))?.value;
    const enable = await api("POST", "/api/v1/devices/wallbox/commands", {
      ...command("enable", { enabled: true }),
    });
    expect(enable.statusCode, enable.body).toBe(200);
    await waitFor(async () => (await status()) === "charging");
    const phases = () =>
      api("POST", "/api/v1/devices/wallbox/commands", command("setPhases", { phases: 1 }));
    const busy = await phases();
    expect(busy.statusCode).toBe(409);
    expect(busy.json()).toMatchObject({ code: "charger-busy", details: { status: "charging" } });

    await api("POST", "/api/v1/devices/wallbox/commands", command("enable", { enabled: false }));
    await waitFor(async () => (await status()) !== "charging");
    // Pausiert, aber der Zähler meldet noch Strom
    const publish = (power: number) =>
      c.ctx.devices.datapoints.publish("simulator", {
        ...{ device: "wallbox", capability: "meter.power@1" },
        ...{ values: { power }, ts: c.ctx.clock.now() },
      });
    publish(500);
    const flowing = await phases();
    expect(flowing.statusCode).toBe(409);
    expect(flowing.json()).toMatchObject({ code: "charger-busy", details: { power: 500 } });
    publish(0);
    const idle = await phases();
    expect(idle.statusCode, idle.body).toBe(200);
    expect((await value(api, "wallbox", "charger.phases@1", "phases"))?.value).toBe(1);
  });

  it("ohne gültigen Status keine Phasenumschaltung (409 `charger-busy`)", async () => {
    const { core: c, api } = await adminCore();
    await createDevice(api, "sim-charger", "Wallbox", { connected: true });
    await allowSwitching(api, "wallbox");
    await waitFor(async () => (await value(api, "wallbox", "charger@1", "status")) !== undefined);
    const fault = "/api/v1/addons/simulator/routes/fault/wallbox";
    expect((await api("POST", fault, { fault: "stale" })).statusCode).toBe(200);
    await advance(c, 60_000);
    const status = await value(api, "wallbox", "charger@1", "status");
    expect(status).toMatchObject({ value: "connected", quality: "stale" });
    const phases = command("setPhases", { phases: 1 });
    const response = await api("POST", "/api/v1/devices/wallbox/commands", phases);
    expect(response.statusCode, response.body).toBe(409);
    expect(response.json()).toMatchObject({ code: "charger-busy" });
  });

  it("ohne Freigabe zum Schalten: 403", async () => {
    const { core: c, api } = await adminCore();
    await createDevice(api, "sim-charger", "Wallbox", { connected: true });
    await allowSwitching(api, "wallbox");
    const { cookie } = userSession(c);
    const response = await c.app.inject({
      method: "POST",
      url: "/api/v1/devices/wallbox/commands",
      headers: {
        cookie: `voltgate_session=${cookie}`,
        ...{ origin: "http://localhost:80", host: "localhost:80" },
      },
      payload: command("setPhases", { phases: 1 }),
    });
    expect(response.statusCode).toBe(403);
  });
});
