import { schemaIssues } from "@voltgate/sdk/internal";
import { AssetOutlook } from "@voltgate/sdk/schema";
import { afterEach, describe, expect, it } from "vitest";
import { BUNDLED_DIR, setupAdmin, startTestCore, type TestCore } from "../helpers.js";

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
  const api = (method: "GET" | "POST", url: string, payload?: object) =>
    c.app.inject({ method, url, headers, ...(payload ? { payload } : {}) });
  const create = async (device: object, asset: object) => {
    const response = await api("POST", "/api/v1/assets", { device, assets: [asset] });
    expect(response.statusCode, response.body).toBe(201);
  };
  await create(sim("sim-switch", "Steckdose"), {
    ...{ function: "consumer", name: "Trockner", switchable: true },
  });
  await create(sim("sim-pv", "Dach"), { function: "producer", name: "PV" });
  return { api, core: c };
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
