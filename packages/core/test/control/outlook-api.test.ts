import { schemaIssues } from "@voltgate/sdk/internal";
import { AssetOutlook } from "@voltgate/sdk/schema";
import { afterEach, describe, expect, it } from "vitest";
import {
  BUNDLED_DIR,
  setupAdmin,
  startTestCore,
  userSession,
  waitFor,
  type TestCore,
} from "../helpers.js";

let core: TestCore | undefined;

afterEach(async () => {
  await core?.stop();
  core = undefined;
});

const SAME_ORIGIN = { origin: "http://localhost:80", host: "localhost:80" };
const sim = (type: string, name: string) => ({ addon: "simulator", type, name, config: {} });

/** Core mit Simulator: Steckdose „Trockner“ (erlaubt) und PV */
async function setup() {
  core = await startTestCore({ bundledAddonsDir: BUNDLED_DIR });
  const c = core;
  const cookie = await setupAdmin(c);
  const headers = { cookie: `voltgate_session=${cookie}`, ...SAME_ORIGIN };
  const api = (method: "GET" | "POST" | "PUT", url: string, payload?: object) =>
    c.app.inject({ method, url, headers, ...(payload ? { payload } : {}) });
  const create = async (device: object, asset: object) => {
    const response = await api("POST", "/api/v1/assets", { device, assets: [asset] });
    expect(response.statusCode, response.body).toBe(201);
  };
  await create(sim("sim-switch", "Steckdose"), {
    ...{ function: "consumer", name: "Trockner", switchable: true },
  });
  await create(sim("sim-pv", "Dach"), { function: "producer", name: "PV" });
  return { api, core: c, headers };
}

const anonymous = (c: TestCore, url: string) =>
  c.app.inject({ method: "GET", url, headers: SAME_ORIGIN });

describe("GET /api/v1/assets/:id/outlook", () => {
  it("liefert einen gültigen Ausblick, auch ohne Anmeldung (publicRead)", async () => {
    const { api, core: c } = await setup();
    const response = await api("GET", "/api/v1/assets/trockner/outlook");
    expect(response.statusCode, response.body).toBe(200);
    const outlook = response.json();
    expect(schemaIssues(AssetOutlook, outlook)).toEqual([]);
    expect(outlook).toMatchObject({
      ...{ asset: "trockner", function: "consumer", switching: "allowed", strategies: [] },
      to: outlook.from + 24 * 3_600_000,
    });
    expect((await anonymous(c, "/api/v1/assets/trockner/outlook")).statusCode).toBe(200);
  });

  it("404 für unbekannte Geräte, 422 für PV, 401 ohne Anmeldung und ohne publicRead", async () => {
    const { api, core: c } = await setup();
    const missing = await api("GET", "/api/v1/assets/weg/outlook");
    expect([missing.statusCode, missing.json().code]).toEqual([404, "asset-not-found"]);
    const pv = await api("GET", "/api/v1/assets/pv/outlook");
    expect([pv.statusCode, pv.json().code]).toEqual([422, "outlook-unsupported"]);
    c.ctx.auth.publicRead = false;
    const denied = await anonymous(c, "/api/v1/assets/trockner/outlook");
    expect([denied.statusCode, denied.json().code]).toEqual([401, "unauthorized"]);
  });
});

describe("GET /api/v1/assets/:id/outlook: Halten am Speicher", () => {
  it("Speicher mit Liste und laufendem Verbraucher: hold mit batteryHoldWhile, ohne Strategie", async () => {
    const { api, core: c } = await setup();
    const create = async (device: object, asset: object) => {
      const response = await api("POST", "/api/v1/assets", { device, assets: [asset] });
      expect(response.statusCode, response.body).toBe(201);
      return response.json<{ assets: { device: string }[] }>().assets[0]?.device ?? "";
    };
    await create(sim("sim-grid", "Netz"), { function: "grid", name: "Netz" });
    await create(sim("sim-battery", "Akku"), { function: "storage", name: "Akku" });
    const heater = { ...sim("sim-switch", "Heizstab"), config: { manual: true } };
    const device = await create(heater, { function: "consumer", name: "Heizstab" });
    const settings = { holdWhile: ["heizstab"] };
    const put = await api("PUT", "/api/v1/assets/akku", {
      function: "storage",
      name: "Akku",
      settings,
    });
    expect(put.statusCode, put.body).toBe(200);
    const on = await api("POST", `/api/v1/addons/simulator/routes/switch/${device}`, { on: true });
    expect(on.statusCode, on.body).toBe(200);
    await waitFor(() => c.ctx.devices.datapoints.values(device, "meter.power@1").power === 2000);
    // Die Startphase dauert mindestens 10 s
    for (let i = 0; i < 3; i++) {
      await c.ctx.control.runCycle();
      await c.clock.advanceAsync(5000);
    }
    await c.ctx.control.runCycle();
    const outlook = (await api("GET", "/api/v1/assets/akku/outlook")).json();
    expect(outlook.battery).toEqual({
      mode: "hold",
      reason: { key: "core.reason.batteryHoldWhile", params: { consumer: "Heizstab" } },
    });
  });
});

const PREVIEW = "/api/v1/assets/trockner/outlook/preview";
const SOC_SWITCH = "strategy-battery/socSwitch";

/** Wie `setup`, dazu Lampe ohne Erlaubnis und `strategy-battery` aktiv, ein Zyklus gelaufen */
async function previewSetup() {
  const env = await setup();
  const { api, core: c } = env;
  const lamp = await api("POST", "/api/v1/assets", {
    device: sim("sim-switch", "Lampe"),
    assets: [{ function: "consumer", name: "Lampe" }],
  });
  expect(lamp.statusCode, lamp.body).toBe(201);
  const enabled = { enabled: true, confirm: true };
  await c.app.inject({
    ...{ method: "PUT", url: "/api/v1/addons/strategy-battery/enabled", payload: enabled },
    headers: env.headers,
  });
  await waitFor(() => c.ctx.addons.host.isRunning("strategy-battery"));
  await c.ctx.control.runCycle();
  return env;
}

/** Anfrage mit Cookie bzw. Token und Origin */
function as(c: TestCore, headers: Record<string, string>) {
  return (url: string, payload: object) =>
    c.app.inject({ method: "POST", url, headers: { ...SAME_ORIGIN, ...headers }, payload });
}

const draft = (config: object, enabled = true) => ({
  targets: { [SOC_SWITCH]: { enabled, config } },
});

describe("POST /api/v1/assets/:id/outlook/preview", () => {
  it("Admin: Entwurf rechnet mit der Strategie, ohne zu speichern; gültige Antwort", async () => {
    const { api, core: c } = await previewSetup();
    const response = await api("POST", PREVIEW, draft({ onAboveSoc: 70 }));
    expect(response.statusCode, response.body).toBe(200);
    const outlook = response.json();
    expect(schemaIssues(AssetOutlook, outlook)).toEqual([]);
    expect(outlook.strategies).toEqual([
      expect.objectContaining({
        ...{ key: SOC_SWITCH, state: "ok" },
        note: { key: "strategy-battery.outlook.soc", params: { on: 70, off: 60 } },
      }),
    ]);
    const saved = await api("POST", PREVIEW, { targets: {} });
    expect(saved.json().strategies).toEqual([]);
    const target = await api("GET", `/api/v1/strategies/${SOC_SWITCH}/targets/trockner`);
    expect(target.json().enabled).toBe(false);
    expect(c.logs.join("")).not.toMatch(/strategy target changed/);
  });

  it("Gerät ohne Erlaubnis: Admin bekommt Strategien, GET …/outlook nicht", async () => {
    const { api } = await previewSetup();
    const url = "/api/v1/assets/lampe/outlook";
    const preview = await api("POST", `${url}/preview`, draft({}));
    expect(preview.json()).toMatchObject({
      switching: "not-allowed",
      strategies: [expect.objectContaining({ key: SOC_SWITCH, state: "ok" })],
    });
    await api("PUT", `/api/v1/strategies/${SOC_SWITCH}/targets/lampe`, {
      enabled: true,
      config: {},
    });
    expect((await api("GET", url)).json().strategies).toEqual([]);
  });

  it("nach dem Speichern eines Ziels zeigt GET …/outlook sofort den neuen Stand", async () => {
    const { api } = await previewSetup();
    const url = "/api/v1/assets/trockner/outlook";
    expect((await api("GET", url)).json().strategies).toEqual([]);
    const put = await api("PUT", `/api/v1/strategies/${SOC_SWITCH}/targets/trockner`, {
      ...{ enabled: true, config: {} },
    });
    expect(put.statusCode).toBe(200);
    expect((await api("GET", url)).json().strategies).toHaveLength(1);
  });

  it("nach dem Umsortieren der Strategien zeigt GET …/outlook sofort die neue Reihenfolge", async () => {
    const { api } = await previewSetup();
    const created = await api("POST", "/api/v1/assets", {
      device: sim("sim-battery", "Akku"),
      assets: [{ function: "storage", name: "Akku" }],
    });
    expect(created.statusCode, created.body).toBe(201);
    const keys = ["strategy-battery/battery", "strategy-battery/forecast"];
    for (const key of keys) {
      const target = { enabled: true, config: {} };
      const put = await api("PUT", `/api/v1/strategies/${key}/targets/akku`, target);
      expect(put.statusCode, put.body).toBe(200);
    }
    const shown = async () =>
      (await api("GET", "/api/v1/assets/akku/outlook"))
        .json<AssetOutlook>()
        .strategies.map((each) => each.key);
    const outlook = (await api("GET", "/api/v1/assets/akku/outlook")).json<AssetOutlook>();
    expect(schemaIssues(AssetOutlook, outlook)).toEqual([]);
    // Ohne Plan liefert keine der beiden Strategien einen geplanten Ladestand
    expect(outlook.strategies.map((each) => each.storage)).toEqual([null, null]);
    for (const order of [keys, [...keys].reverse()]) {
      const put = await api("PUT", "/api/v1/strategies/order", { order });
      expect(put.statusCode, put.body).toBe(200);
      expect(await shown()).toEqual(order);
    }
  });

  it("Benutzer: mit Freigabe 200, ohne 403, ohne Erlaubnis not-granted", async () => {
    const { core: c } = await previewSetup();
    const granted = userSession(c, { grants: ["trockner", "lampe"] });
    const user = as(c, { cookie: `voltgate_session=${granted.cookie}` });
    expect((await user(PREVIEW, draft({}))).statusCode).toBe(200);
    const lamp = await user("/api/v1/assets/lampe/outlook/preview", draft({}));
    expect([lamp.statusCode, lamp.json().code]).toEqual([403, "not-granted"]);
    const other = userSession(c, { login: "mia" });
    const denied = await as(c, { cookie: `voltgate_session=${other.cookie}` })(PREVIEW, draft({}));
    expect([denied.statusCode, denied.json().code]).toEqual([403, "not-granted"]);
  });

  it("Token control, Startpasswort, ohne Sitzung und fremder Origin werden abgelehnt", async () => {
    const { api, core: c, headers } = await previewSetup();
    const created = await api("POST", "/api/v1/auth/tokens", { name: "ha", scope: "control" });
    const token = as(c, { authorization: `Bearer ${created.json().token}` });
    const byToken = await token(PREVIEW, draft({}));
    expect([byToken.statusCode, byToken.json().code]).toEqual([403, "forbidden"]);
    const fresh = userSession(c, { login: "neu", grants: ["trockner"], passwordChange: true });
    const mustChange = await as(c, { cookie: `voltgate_session=${fresh.cookie}` })(
      PREVIEW,
      draft({}),
    );
    expect([mustChange.statusCode, mustChange.json().code]).toEqual([
      403,
      "password-change-required",
    ]);
    const anonymous = await as(c, {})(PREVIEW, draft({}));
    expect(anonymous.statusCode).toBe(401);
    const evil = await c.app.inject({
      ...{ method: "POST", url: PREVIEW, payload: draft({}) },
      headers: { ...headers, origin: "http://evil.example" },
    });
    expect(evil.statusCode).toBe(403);
  });

  it("422 settings-invalid und outlook-unsupported, 404 strategy-not-found, 400 ab 51 Einträgen", async () => {
    const { api } = await previewSetup();
    const invalid = await api("POST", PREVIEW, draft({ onAboveSoc: 500 }));
    expect(invalid.statusCode).toBe(422);
    expect(invalid.json()).toMatchObject({
      code: "settings-invalid",
      details: { fields: { onAboveSoc: expect.any(Object) } },
    });
    const pv = await api("POST", "/api/v1/assets/pv/outlook/preview", { targets: {} });
    expect([pv.statusCode, pv.json().code]).toEqual([422, "outlook-unsupported"]);
    const unknown = await api("POST", PREVIEW, {
      targets: { "strategy-weg/x": { enabled: true, config: {} } },
    });
    expect([unknown.statusCode, unknown.json().code]).toEqual([404, "strategy-not-found"]);
    const many = Object.fromEntries(
      Array.from({ length: 51 }, (_, i) => [`a/${i}`, { enabled: false, config: {} }]),
    );
    expect((await api("POST", PREVIEW, { targets: many })).statusCode).toBe(400);
  });
});
