import type { Asset, ConsumerList } from "@voltgate/sdk/schema";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BUNDLED_DIR, setupAdmin, startTestCore, type TestCore } from "../helpers.js";

let core: TestCore | undefined;

afterEach(async () => {
  await core?.stop();
  core = undefined;
});

type Method = "GET" | "POST" | "PUT" | "DELETE";
const SAME_ORIGIN = { origin: "http://localhost:80", host: "localhost:80" };

/** Core mit Simulator; `api` als Admin, `as(token)` mit API-Token */
async function adminCore() {
  core = await startTestCore({ bundledAddonsDir: BUNDLED_DIR });
  const c = core;
  const cookie = await setupAdmin(c);
  const headers = { cookie: `voltgate_session=${cookie}`, ...SAME_ORIGIN };
  const api = (method: Method, url: string, payload?: object) =>
    c.app.inject({ method, url, headers, ...(payload ? { payload } : {}) });
  const token = async (scope: string) => {
    const created = await api("POST", "/api/v1/auth/tokens", { name: scope, scope });
    const bearer = { authorization: `Bearer ${created.json().token}` };
    return (method: Method, url: string, payload?: object) =>
      c.app.inject({ method, url, headers: bearer, ...(payload ? { payload } : {}) });
  };
  return { core: c, api, token };
}

type Api = Awaited<ReturnType<typeof adminCore>>["api"];

const sim = (type: string, name: string) => ({ addon: "simulator", type, name, config: {} });

async function createAssets(api: Api, device: object, assets: object[]): Promise<Asset[]> {
  const response = await api("POST", "/api/v1/assets", { device, assets });
  expect(response.statusCode, response.body).toBe(201);
  return response.json().assets;
}

const command = (capability: string, name: string, args: object) => ({ capability, name, args });

describe("Geräte-API (Assets)", () => {
  it("legt Geräte mit neuer Verbindung an, ändert und entfernt sie; read darf nur lesen", async () => {
    const { api, token } = await adminCore();
    const [plug] = await createAssets(api, sim("sim-switch", "Steckdose"), [
      { function: "consumer", name: "Trockner", icon: "washer" },
    ]);
    expect(plug).toMatchObject({
      ...{ id: "trockner", device: "steckdose", function: "consumer", icon: "washer" },
      ...{ switchable: false, capability: "meter.power@1", room: null, circuit: null },
    });
    const read = await token("read");
    expect((await read("GET", "/api/v1/assets")).json().assets).toHaveLength(1);
    expect((await read("GET", "/api/v1/assets/trockner")).json().name).toBe("Trockner");
    const body = { function: "consumer", name: "Waschmaschine" };
    expect((await read("PUT", "/api/v1/assets/trockner", body)).statusCode).toBe(403);
    expect((await read("DELETE", "/api/v1/assets/trockner")).statusCode).toBe(403);
    const create = {
      device: { id: "steckdose" },
      assets: [{ function: "measurement", name: "M" }],
    };
    expect((await read("POST", "/api/v1/assets", create)).statusCode).toBe(403);
    // Ohne Anmeldung nur Lesen (publicRead), Ändern ergibt 401
    const anonymous = await core!.app.inject({
      ...{ method: "PUT", url: "/api/v1/assets/trockner", headers: SAME_ORIGIN },
      payload: body,
    });
    expect(anonymous.statusCode).toBe(401);

    const changed = await api("PUT", "/api/v1/assets/trockner", body);
    expect(changed.json()).toMatchObject({ id: "trockner", name: "Waschmaschine", icon: null });
    expect((await api("GET", "/api/v1/assets/weg")).json().code).toBe("asset-not-found");
    // Mit dem letzten Gerät geht auch die Verbindung
    expect((await api("DELETE", "/api/v1/assets/trockner")).statusCode).toBe(200);
    expect((await api("GET", "/api/v1/devices/steckdose")).statusCode).toBe(404);
  });

  it("zwei Geräte an einer Verbindung; ein ungültiger Block legt nichts an", async () => {
    const { api } = await adminCore();
    const wallbox = sim("sim-charger", "Wallbox");
    const refused = await api("POST", "/api/v1/assets", {
      device: wallbox,
      assets: [
        { function: "consumer", name: "Auto" },
        { function: "measurement", name: "Zähler" },
      ],
    });
    // Der Verbraucher belegt schon meter.power@1
    expect(refused.statusCode).toBe(409);
    expect(refused.json()).toMatchObject({ code: "capability-in-use" });
    expect((await api("GET", "/api/v1/devices")).json().devices).toEqual([]);
    expect((await api("GET", "/api/v1/assets")).json().assets).toEqual([]);

    const battery = await createAssets(api, sim("sim-battery", "ESS"), [
      { function: "storage", name: "Speicher", settings: { priorityUntilSoc: 30 } },
    ]);
    expect(battery[0]).toMatchObject({
      capability: "battery@1",
      settings: { priorityUntilSoc: 30 },
    });
    const second = await api("POST", "/api/v1/assets", {
      device: { id: "ess" },
      assets: [{ function: "storage", name: "Speicher 2" }],
    });
    expect(second.json().code).toBe("capability-in-use");
  });

  it("prüft Funktion, Netz, Raum, Kreis, Settings und reservierte Kennungen", async () => {
    const { api } = await adminCore();
    await createAssets(api, sim("sim-grid", "Zähler"), [{ function: "grid", name: "Netz" }]);
    const secondGrid = await api("POST", "/api/v1/assets", {
      device: sim("sim-house", "Haus"),
      assets: [{ function: "grid", name: "Netz 2" }],
    });
    expect(secondGrid.statusCode).toBe(409);
    expect(secondGrid.json().code).toBe("grid-exists");
    const invalid = await api("POST", "/api/v1/assets", {
      device: sim("sim-tariff", "Tarif"),
      assets: [{ function: "consumer", name: "Tarif" }],
    });
    expect(invalid.statusCode).toBe(422);
    expect(invalid.json().code).toBe("function-invalid");
    for (const [field, code] of [
      ["room", "room-not-found"],
      ["circuit", "circuit-not-found"],
    ]) {
      const missing = await api("POST", "/api/v1/assets", {
        device: sim("sim-pv", "PV"),
        assets: [{ function: "producer", name: "PV", [field]: "weg" }],
      });
      expect(missing.json().code).toBe(code);
    }
    const settings = await api("POST", "/api/v1/assets", {
      device: sim("sim-pv", "PV"),
      assets: [{ function: "producer", name: "PV", settings: { priorityUntilSoc: 30 } }],
    });
    expect(settings.json().code).toBe("settings-invalid");
    // `grid` und `new` sind reserviert (Netzknoten bzw. Route der Shell)
    const ids = await createAssets(api, sim("sim-pv", "Dach"), [
      { function: "producer", name: "Grid" },
    ]);
    expect(ids[0]?.id).toBe("grid-2");
    const more = await createAssets(api, sim("sim-house", "Haus"), [
      { function: "consumer", name: "New" },
    ]);
    expect(more[0]?.id).toBe("new-2");
  });

  it("sicherer Zustand „An“: für Schaltgeräte erlaubt, für Wallboxen 422 und nie geliefert", async () => {
    const { core: c, api } = await adminCore();
    for (const [type, name] of [
      ["sim-charger", "Wallbox"],
      ["sim-switch", "Plug"],
    ] as const)
      await createAssets(api, sim(type, `${name} V`), [
        { function: "consumer", name, switchable: true },
      ]);
    const put = (id: string, settings: object) =>
      api("PUT", `/api/v1/consumers/${id}`, { settings });
    expect((await put("plug", { safeState: "on" })).json().settings.safeState).toBe("on");
    const invalid = await put("wallbox", { safeState: "on" });
    expect(invalid.statusCode).toBe(422);
    expect(invalid.json()).toMatchObject({
      code: "settings-invalid",
      details: { fields: { safeState: { code: "option" } } },
    });
    // Felder anderer Arten nimmt die API weiter an
    const hold = await put("wallbox", { safeState: "hold", nominalPower: 1000 });
    expect(hold.statusCode, hold.body).toBe(200);
    expect(hold.json().settings.safeState).toBe("hold");
    // Aus einer früheren Version gespeichert: gilt und erscheint als „Aus“
    c.ctx.control.store.saveConsumerSettings("wallbox", { safeState: "on" });
    const stored = await api("GET", "/api/v1/consumers/wallbox");
    expect(stored.json().settings.safeState).toBe("off");
  });

  it("„Halten, solange läuft“ am Speicher: nur Verbraucher, Fehler je Feld", async () => {
    const { api } = await adminCore();
    await createAssets(api, sim("sim-battery", "Speicher"), [
      { function: "storage", name: "Akku" },
    ]);
    await createAssets(api, sim("sim-charger", "Box"), [{ function: "consumer", name: "Wallbox" }]);
    await createAssets(api, sim("sim-pv", "PV"), [{ function: "producer", name: "Dach" }]);
    const put = (settings: object) =>
      api("PUT", "/api/v1/assets/akku", { function: "storage", name: "Akku", settings });
    const ok = await put({ priorityUntilSoc: 40, holdWhile: ["wallbox"] });
    expect(ok.statusCode, ok.body).toBe(200);
    expect(ok.json().settings).toEqual({ priorityUntilSoc: 40, holdWhile: ["wallbox"] });
    for (const holdWhile of [["weg"], ["dach"], ["wallbox", 3]]) {
      const invalid = await put({ holdWhile });
      expect(invalid.statusCode).toBe(422);
      expect(invalid.json()).toMatchObject({
        code: "settings-invalid",
        details: { fields: { holdWhile: {} } },
      });
    }
    const foreign = await put({ efficiency: 90 });
    expect(foreign.statusCode).toBe(422);
    expect(foreign.json().details.fields).toEqual({ efficiency: { code: "unknown" } });
    const range = await put({ priorityUntilSoc: 120 });
    expect(range.json().details.fields).toEqual({
      priorityUntilSoc: { code: "max", params: { max: 100 } },
    });
    const properties = await put({ capacity: 9.5, reserveSoc: 20, chargePower: 3500 });
    expect(properties.statusCode, properties.body).toBe(200);
    expect(properties.json().settings).toEqual({
      capacity: 9.5,
      reserveSoc: 20,
      chargePower: 3500,
    });
    const invalid = await put({ capacity: 9.3, reserveSoc: 95, chargePower: 50 });
    expect(Object.keys(invalid.json().details.fields).sort()).toEqual([
      "capacity",
      "chargePower",
      "reserveSoc",
    ]);
    const keep = await put({ keepReserve: true });
    expect(keep.statusCode, keep.body).toBe(200);
    expect((await api("GET", "/api/v1/assets/akku")).json().settings).toEqual({
      keepReserve: true,
    });
    const text = await put({ keepReserve: "ja" });
    expect(text.statusCode).toBe(422);
    expect(text.json()).toMatchObject({
      code: "settings-invalid",
      details: { fields: { keepReserve: {} } },
    });
    const phases = await put({ phases: "3" });
    expect(phases.statusCode, phases.body).toBe(200);
    expect(phases.json().settings).toEqual({ phases: "3" });
    expect((await put({ phases: null })).json().settings).toEqual({});
    const two = await put({ phases: "2" });
    expect(two.statusCode).toBe(422);
    expect(two.json()).toMatchObject({
      code: "settings-invalid",
      details: { fields: { phases: {} } },
    });
  });

  it("Entfernen und Funktionswechsel eines Verbrauchers bereinigen die Listen der Speicher", async () => {
    const { api } = await adminCore();
    await createAssets(api, sim("sim-battery", "Speicher"), [
      { function: "storage", name: "Akku" },
    ]);
    await createAssets(api, sim("sim-charger", "Box"), [{ function: "consumer", name: "Wallbox" }]);
    await createAssets(api, sim("sim-switch", "Plug"), [
      { function: "consumer", name: "Heizstab" },
    ]);
    await api("PUT", "/api/v1/assets/akku", {
      ...{ function: "storage", name: "Akku" },
      settings: { holdWhile: ["wallbox", "heizstab"] },
    });
    const settings = async () => (await api("GET", "/api/v1/assets/akku")).json().settings;
    expect((await api("DELETE", "/api/v1/assets/wallbox")).statusCode).toBe(200);
    expect(await settings()).toEqual({ holdWhile: ["heizstab"] });
    const changed = await api("PUT", "/api/v1/assets/heizstab", {
      function: "measurement",
      name: "Heizstab",
    });
    expect(changed.statusCode, changed.body).toBe(200);
    expect(await settings()).toEqual({});
  });

  it("Verbraucher ohne Erlaubnis: kein Modus und kein Befehl, auch nicht mit Token control", async () => {
    const { api, token } = await adminCore();
    await createAssets(api, sim("sim-switch", "Plug"), [{ function: "consumer", name: "Plug" }]);
    await createAssets(api, sim("sim-charger", "Box"), [{ function: "consumer", name: "Auto" }]);
    const control = await token("control");
    const on = command("switch@1", "set", { on: true });
    const phases = command("charger.phases@1", "setPhases", { phases: 1 });
    const refused = [
      await api("PUT", "/api/v1/consumers/plug/mode", { mode: "on" }),
      await control("POST", "/api/v1/devices/plug/commands", on),
      await api("POST", "/api/v1/devices/box/commands", phases),
    ];
    for (const response of refused) {
      expect(response.statusCode, response.body).toBe(409);
      expect(response.json().code).toBe("switching-not-allowed");
    }
    for (const id of ["plug", "auto"]) {
      const allow = await api("PUT", `/api/v1/assets/${id}/switchable`, { switchable: true });
      expect(allow.statusCode).toBe(200);
    }
    const allowed = [
      await api("PUT", "/api/v1/consumers/plug/mode", { mode: "on" }),
      await control("POST", "/api/v1/devices/plug/commands", on),
      await api("POST", "/api/v1/devices/box/commands", phases),
    ];
    for (const response of allowed) expect(response.statusCode, response.body).toBe(200);
    expect((await api("GET", "/api/v1/assets/auto")).json().capability).toBe("charger@1");
  });

  it("Speicher dürfen immer schalten; die Erlaubnis gibt es nur, wo sie passt", async () => {
    const { api } = await adminCore();
    const [storage] = await createAssets(api, sim("sim-battery", "ESS"), [
      { function: "storage", name: "Speicher", switchable: false },
    ]);
    expect(storage?.switchable).toBe(true);
    const hold = command("battery.control@1", "setMode", { mode: "hold" });
    expect((await api("POST", "/api/v1/devices/ess/commands", hold)).statusCode).toBe(200);
    // Speicher, Messung am Verbraucher ohne Schalter und Erzeuger: Erlaubnis nicht änderbar
    const [meter] = await createAssets(api, sim("sim-house", "Haus"), [
      { function: "consumer", name: "Haus", switchable: true },
    ]);
    expect(meter?.switchable).toBe(false);
    await createAssets(api, sim("sim-pv", "PV"), [{ function: "producer", name: "PV" }]);
    for (const id of ["speicher", "haus", "pv"]) {
      for (const switchable of [true, false]) {
        const response = await api("PUT", `/api/v1/assets/${id}/switchable`, { switchable });
        expect(response.statusCode, `${id} ${switchable}`).toBe(422);
        expect(response.json().code).toBe("function-invalid");
      }
    }
    expect((await api("GET", "/api/v1/assets/speicher")).json().switchable).toBe(true);
  });

  it("neue Verbindung mit erkannten provides: Funktionen und Capability folgen ihnen", async () => {
    const { api } = await adminCore();
    const detected = (name: string) => ({ ...sim("sim-switch", name), provides: ["switch@1"] });
    const measuring = await api("POST", "/api/v1/assets", {
      device: detected("Zähler"),
      assets: [{ function: "measurement", name: "Messung" }],
    });
    expect(measuring.statusCode).toBe(422);
    expect(measuring.json().code).toBe("function-invalid");
    expect((await api("GET", "/api/v1/devices")).json().devices).toEqual([]);
    const [allowed] = await createAssets(api, detected("Truhe"), [
      { function: "consumer", name: "Truhe", switchable: true },
    ]);
    expect(allowed).toMatchObject({ switchable: true, capability: "switch@1" });
    const [plain] = await createAssets(api, detected("Lampe"), [
      { function: "consumer", name: "Lampe" },
    ]);
    expect(plain).toMatchObject({ switchable: false, capability: null });
    expect((await api("GET", "/api/v1/devices/truhe")).json().device.provides).toEqual([
      "switch@1",
    ]);
  });

  it("Erlaubnis aus: Modus „Aus“, Handschaltung gelöscht, veröffentlicht, kein Befehl", async () => {
    const { api, core: c } = await adminCore();
    await createAssets(api, sim("sim-switch", "Plug"), [
      { function: "consumer", name: "Plug", switchable: true },
    ]);
    await api("PUT", "/api/v1/consumers/plug/mode", { mode: "on" });
    c.ctx.control.store.setManual("plug", { mode: "on", since: 1, until: null });
    const published: unknown[] = [];
    const unsubscribe = c.ctx.events.subscribe("consumers", (list) => published.push(list));
    const commands = vi.spyOn(c.ctx.devices, "command");
    const off = await api("PUT", "/api/v1/assets/plug/switchable", { switchable: false });
    expect(off.json()).toMatchObject({ switchable: false, capability: "meter.power@1" });
    const plug = (await api("GET", "/api/v1/consumers")).json<ConsumerList>().consumers[0];
    expect(plug).toMatchObject({ id: "plug", mode: "off", manual: null, kind: "meter" });
    expect(published.length).toBeGreaterThan(1);
    expect(commands).not.toHaveBeenCalled();
    expect(c.logs.join("\n")).toMatch(/switching disabled.*asset=plug/);
    unsubscribe();
    const grid = await createAssets(api, sim("sim-grid", "Netz"), [
      { function: "grid", name: "Netz" },
    ]);
    const pv = await createAssets(api, sim("sim-pv", "PV"), [
      { function: "producer", name: "PV", switchable: true },
    ]);
    expect(pv[0]?.switchable).toBe(false);
    const notSwitchable = await api("PUT", `/api/v1/assets/${grid[0]?.id}/switchable`, {
      switchable: true,
    });
    expect(notSwitchable.statusCode).toBe(422);
  });

  it("Verbindung löschen entfernt ihre Geräte; Dienste entstehen einmal", async () => {
    const { api, core: c } = await adminCore();
    await createAssets(api, sim("sim-battery", "ESS"), [{ function: "storage", name: "Speicher" }]);
    expect((await api("DELETE", "/api/v1/devices/ess")).statusCode).toBe(200);
    expect((await api("GET", "/api/v1/assets")).json().assets).toEqual([]);

    const tariff = await api("POST", "/api/v1/devices", sim("sim-tariff", "Tarif"));
    expect(tariff.statusCode, tariff.body).toBe(201);
    c.ctx.assets.ensureServiceAssets();
    c.ctx.assets.ensureServiceAssets();
    const assets = (await api("GET", "/api/v1/assets")).json<{ assets: Asset[] }>().assets;
    expect(assets).toEqual([
      expect.objectContaining({ device: "tarif", function: "service", capability: null }),
    ]);
  });

  it("„Gerät hinzufügen“ legt einen Dienst mit neuer Verbindung an, ohne zweites Dienst-Gerät", async () => {
    const { api, core: c } = await adminCore();
    const created = await createAssets(api, sim("sim-forecast", "Dachfläche"), [
      { function: "service", name: "Dachfläche Haus" },
    ]);
    expect(created).toEqual([
      expect.objectContaining({ function: "service", name: "Dachfläche Haus", room: null }),
    ]);
    c.ctx.assets.ensureServiceAssets();
    expect((await api("GET", "/api/v1/assets")).json().assets).toHaveLength(1);
  });

  it("eine Verbindung nur mit weather@1 bekommt ein Dienst-Gerät", async () => {
    const { api, core: c } = await adminCore();
    const weather = await api("POST", "/api/v1/devices", sim("sim-weather", "Wetter"));
    expect(weather.statusCode, weather.body).toBe(201);
    c.ctx.assets.ensureServiceAssets();
    const assets = (await api("GET", "/api/v1/assets")).json<{ assets: Asset[] }>().assets;
    expect(assets).toEqual([expect.objectContaining({ device: "wetter", function: "service" })]);
  });
});
