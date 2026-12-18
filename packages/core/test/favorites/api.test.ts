// Favoriten: GET/PUT/DELETE /api/v1/favorites je Sitzung, anonym die des ältesten Admins, WS `favorites`
import { afterEach, describe, expect, it } from "vitest";
import { BUNDLED_DIR, setupAdmin, startTestCore, userSession, type TestCore } from "../helpers.js";

let core: TestCore | undefined;

afterEach(async () => {
  await core?.stop();
  core = undefined;
});

type Method = "GET" | "PUT" | "DELETE" | "POST";
const SAME_ORIGIN = { origin: "http://localhost:80", host: "localhost:80" };

function client(c: TestCore, cookie?: string) {
  const headers = { ...SAME_ORIGIN, ...(cookie && { cookie: `voltgate_session=${cookie}` }) };
  return (method: Method, url: string, payload?: object) =>
    c.app.inject({ method, url, headers, ...(payload ? { payload } : {}) });
}

const sim = (type: string, name: string) => ({ addon: "simulator", type, name, config: {} });

/** Steckdose, Wallbox, Zähler und ein Tarif (Dienst); Admin-Client und User `jonas` */
async function plant() {
  core = await startTestCore({ bundledAddonsDir: BUNDLED_DIR });
  const admin = client(core, await setupAdmin(core));
  const create = async (device: object, asset: object) => {
    const response = await admin("POST", "/api/v1/assets", { device, assets: [asset] });
    expect(response.statusCode, response.body).toBe(201);
  };
  await create(sim("sim-switch", "Plug"), { function: "consumer", name: "Plug", switchable: true });
  await create(sim("sim-charger", "Box"), { function: "consumer", name: "Wallbox" });
  await create(sim("sim-house", "Haus"), { function: "measurement", name: "Zaehler" });
  const tariff = await admin("POST", "/api/v1/devices", sim("sim-tariff", "Tarif"));
  expect(tariff.statusCode, tariff.body).toBe(201);
  const jonas = userSession(core);
  return { core, admin, jonas, user: client(core, jonas.cookie), anon: client(core) };
}

const fav = (id: string) => `/api/v1/favorites/${id}`;

describe("/api/v1/favorites", () => {
  it("setzt und löscht Favoriten der Sitzung in der Reihenfolge des Setzens", async () => {
    const { admin, user } = await plant();
    expect((await admin("GET", "/api/v1/favorites")).json()).toEqual({
      assets: [],
      owner: "session",
    });
    for (const id of ["wallbox", "plug", "zaehler", "wallbox"]) {
      const response = await admin("PUT", fav(id));
      expect(response.statusCode, response.body).toBe(200);
    }
    expect((await admin("GET", "/api/v1/favorites")).json().assets).toEqual([
      "wallbox",
      "plug",
      "zaehler",
    ]);
    const removed = await admin("DELETE", fav("plug"));
    expect(removed.json()).toEqual({ assets: ["wallbox", "zaehler"], owner: "session" });
    expect((await admin("PUT", fav("plug"))).json().assets).toEqual(["wallbox", "zaehler", "plug"]);
    // Jeder Benutzer hat eigene Favoriten
    expect((await user("PUT", fav("zaehler"))).json()).toEqual({
      assets: ["zaehler"],
      owner: "session",
    });
  });

  it("lehnt Dienste (422) und unbekannte Geräte (404) ab", async () => {
    const { admin } = await plant();
    const { assets } = (await admin("GET", "/api/v1/assets")).json<{
      assets: { id: string; function: string }[];
    }>();
    const service = assets.find((asset) => asset.function === "service");
    expect(service).toBeDefined();
    const invalid = await admin("PUT", fav(service?.id ?? ""));
    expect(invalid.statusCode).toBe(422);
    expect(invalid.json().code).toBe("function-invalid");
    const unknown = await admin("PUT", fav("gibtsnicht"));
    expect(unknown.statusCode).toBe(404);
    expect(unknown.json().code).toBe("asset-not-found");
  });

  it("Setzen braucht eine Sitzung: Token und anonym 403, ohne Lesen ohne Anmeldung 401", async () => {
    const { core: c, admin, anon } = await plant();
    expect((await anon("PUT", fav("plug"))).json().code).toBe("forbidden");
    expect((await anon("DELETE", fav("plug"))).statusCode).toBe(403);
    const created = await admin("POST", "/api/v1/auth/tokens", { name: "HA", scope: "admin" });
    const token = created.json<{ token: string }>().token;
    const viaToken = await c.app.inject({
      ...{ method: "PUT", url: fav("plug") },
      headers: { authorization: `Bearer ${token}` },
    });
    expect(viaToken.statusCode).toBe(403);
    c.ctx.auth.publicRead = false;
    expect((await anon("GET", "/api/v1/favorites")).statusCode).toBe(401);
  });

  it("nach einem Startpasswort sind Favoriten gesperrt (403 password-change-required)", async () => {
    const { core: c } = await plant();
    const lea = userSession(c, { login: "lea", name: "Lea", passwordChange: true });
    const response = await client(c, lea.cookie)("PUT", fav("plug"));
    expect(response.statusCode).toBe(403);
    expect(response.json().code).toBe("password-change-required");
  });

  it("ohne Sitzung die Favoriten des ältesten Admins, auch nach dem Löschen des ersten", async () => {
    const { core: c, admin, user, anon } = await plant();
    await admin("PUT", fav("wallbox"));
    await user("PUT", fav("plug"));
    expect((await anon("GET", "/api/v1/favorites")).json()).toEqual({
      assets: ["wallbox"],
      owner: "admin",
    });
    const mara = userSession(c, { login: "mara", name: "Mara", role: "admin" });
    await client(c, mara.cookie)("PUT", fav("zaehler"));
    expect((await client(c, mara.cookie)("DELETE", "/api/v1/users/1")).statusCode).toBe(200);
    expect((await anon("GET", "/api/v1/favorites")).json()).toEqual({
      assets: ["zaehler"],
      owner: "admin",
    });
  });

  it("vergisst Favoriten entfernter Geräte (CASCADE)", async () => {
    const { admin } = await plant();
    await admin("PUT", fav("plug"));
    await admin("PUT", fav("wallbox"));
    expect((await admin("DELETE", "/api/v1/assets/plug")).statusCode).toBe(200);
    expect((await admin("GET", "/api/v1/favorites")).json().assets).toEqual(["wallbox"]);
  });

  it("meldet Änderungen über WS `favorites` mit der ID des Benutzers", async () => {
    const { core: c, admin, user, jonas } = await plant();
    const events: unknown[] = [];
    const stop = c.ctx.events.subscribe("favorites", (payload) => events.push(payload));
    await admin("PUT", fav("plug"));
    await user("PUT", fav("plug"));
    await user("DELETE", fav("plug"));
    stop();
    expect(events).toEqual([{ user: null }, { user: 1 }, { user: jonas.id }, { user: jonas.id }]);
  });
});
