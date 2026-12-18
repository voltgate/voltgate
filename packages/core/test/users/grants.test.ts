// Freigaben: PUT /api/v1/users/:id/grants und `grant` an Modus, Befehlen und Strategie-Zielen
import { afterEach, describe, expect, it } from "vitest";
import {
  BUNDLED_DIR,
  HELLO_DIST,
  seedHouse,
  setupAdmin,
  startTestCore,
  userSession,
  waitFor,
  zipAddon,
  type TestCore,
} from "../helpers.js";

let core: TestCore | undefined;

afterEach(async () => {
  await core?.stop();
  core = undefined;
});

type Method = "GET" | "POST" | "PUT" | "DELETE";
const SAME_ORIGIN = { origin: "http://localhost:80", host: "localhost:80" };

/** Anfragen mit dem Cookie einer Sitzung bzw. ohne (anonym) */
function client(c: TestCore, cookie?: string) {
  const headers = { ...SAME_ORIGIN, ...(cookie && { cookie: `voltgate_session=${cookie}` }) };
  return (method: Method, url: string, payload?: object) =>
    c.app.inject({ method, url, headers, ...(payload ? { payload } : {}) });
}

function bearer(c: TestCore, token: string) {
  return (method: Method, url: string, payload?: object) =>
    c.app.inject({
      ...{ method, url, headers: { authorization: `Bearer ${token}` } },
      ...(payload ? { payload } : {}),
    });
}

const sim = (type: string, name: string) => ({ addon: "simulator", type, name, config: {} });
const command = (capability: string, name: string, args: object) => ({ capability, name, args });

/**
 * Simulator mit Steckdose (Erlaubnis), Wallbox (Erlaubnis), Steckdose ohne Erlaubnis, Hauszähler und
 * Speicher; Admin-Client und User `jonas`
 */
async function plant() {
  core = await startTestCore({ bundledAddonsDir: BUNDLED_DIR });
  const admin = client(core, await setupAdmin(core));
  const create = async (device: object, asset: object) => {
    const response = await admin("POST", "/api/v1/assets", { device, assets: [asset] });
    expect(response.statusCode, response.body).toBe(201);
  };
  await create(sim("sim-switch", "Plug"), { function: "consumer", name: "Plug", switchable: true });
  await create(sim("sim-charger", "Box"), {
    ...{ function: "consumer", name: "Wallbox", switchable: true },
  });
  await create(sim("sim-switch", "Lampe"), { function: "consumer", name: "Lampe" });
  await create(sim("sim-house", "Haus"), { function: "measurement", name: "Zaehler" });
  await create(sim("sim-battery", "ESS"), { function: "storage", name: "Speicher" });
  const jonas = userSession(core);
  return { core, admin, jonas, user: client(core, jonas.cookie) };
}

const grantsOf = (id: number) => `/api/v1/users/${id}/grants`;

describe("PUT /api/v1/users/:id/grants", () => {
  it("speichert freigebbare Geräte, lehnt Messpunkte ab und vergisst entfernte Geräte", async () => {
    const { admin, jonas } = await plant();
    const saved = await admin("PUT", grantsOf(jonas.id), { assets: ["plug", "speicher", "lampe"] });
    expect(saved.statusCode, saved.body).toBe(200);
    expect(saved.json().grants).toEqual(["lampe", "plug", "speicher"]);
    for (const asset of ["zaehler", "weg"]) {
      const invalid = await admin("PUT", grantsOf(jonas.id), { assets: ["plug", asset] });
      expect(invalid.statusCode).toBe(422);
      expect(invalid.json()).toMatchObject({ code: "grant-invalid", details: { asset } });
    }
    expect((await admin("GET", "/api/v1/users")).json().users[1].grants).toHaveLength(3);
    expect((await admin("DELETE", "/api/v1/assets/lampe")).statusCode).toBe(200);
    expect((await admin("GET", "/api/v1/users")).json().users[1].grants).toEqual([
      "plug",
      "speicher",
    ]);
    const missing = await admin("PUT", grantsOf(99), { assets: [] });
    expect(missing.json().code).toBe("user-not-found");
    expect(
      core!.logs.some((l) => l.includes("user grants changed") && l.includes("by=admin")),
    ).toBe(true);
  });

  it("nur für Admins: User-Sitzung und Token control 403, anonym 401", async () => {
    const { admin, jonas, user } = await plant();
    const created = await admin("POST", "/api/v1/auth/tokens", { name: "ha", scope: "control" });
    const token = bearer(core!, created.json().token);
    const body = { assets: ["plug"] };
    expect((await user("PUT", grantsOf(jonas.id), body)).statusCode).toBe(403);
    expect((await token("PUT", grantsOf(jonas.id), body)).statusCode).toBe(403);
    expect((await client(core!)("PUT", grantsOf(jonas.id), body)).statusCode).toBe(401);
  });
});

describe("Schalten mit Freigabe", () => {
  it("Modus nur mit Freigabe; ohne Erlaubnis not-granted, der Admin bekommt 409", async () => {
    const { admin, jonas, user } = await plant();
    await admin("PUT", grantsOf(jonas.id), { assets: ["plug", "lampe"] });
    const on = { mode: "on" };
    expect((await user("PUT", "/api/v1/consumers/plug/mode", on)).statusCode).toBe(200);
    const wallbox = await user("PUT", "/api/v1/consumers/wallbox/mode", on);
    expect(wallbox.statusCode).toBe(403);
    expect(wallbox.json().code).toBe("not-granted");
    // Freigegeben, aber ohne „Schalten erlauben“: die Erlaubnis zählt zuerst
    const lamp = await user("PUT", "/api/v1/consumers/lampe/mode", on);
    expect(lamp.json().code).toBe("not-granted");
    const adminLamp = await admin("PUT", "/api/v1/consumers/lampe/mode", on);
    expect(adminLamp.statusCode).toBe(409);
    expect(adminLamp.json().code).toBe("switching-not-allowed");
    expect(
      core!.logs.some((l) => l.includes("consumer mode changed") && l.includes("by=jonas")),
    ).toBe(true);
  });

  it("Befehle: steuernde mit Freigabe, nicht steuernde nie; Addon-Routen control gesperrt", async () => {
    const { admin, jonas, user } = await plant();
    await admin("PUT", grantsOf(jonas.id), { assets: ["plug", "speicher"] });
    const on = command("switch@1", "set", { on: true });
    expect((await user("POST", "/api/v1/devices/plug/commands", on)).statusCode).toBe(200);
    const hold = command("battery.control@1", "setMode", { mode: "hold" });
    expect((await user("POST", "/api/v1/devices/ess/commands", hold)).statusCode).toBe(200);
    const box = await user(
      "POST",
      "/api/v1/devices/box/commands",
      command("charger@1", "stop", {}),
    );
    expect(box.json().code).toBe("not-granted");
    const meter = await user(
      "POST",
      "/api/v1/devices/haus/commands",
      command("meter.power@1", "x", {}),
    );
    expect(meter.statusCode).toBe(403);
    const route = await user("POST", "/api/v1/addons/simulator/routes/switch/plug", { on: true });
    expect(route.statusCode).toBe(403);
    expect(route.json().code).toBe("forbidden");
  });

  it("Token control schaltet alle Geräte mit Erlaubnis wie bisher", async () => {
    const { admin } = await plant();
    const created = await admin("POST", "/api/v1/auth/tokens", { name: "ha", scope: "control" });
    const token = bearer(core!, created.json().token);
    for (const id of ["plug", "wallbox"]) {
      const response = await token("PUT", `/api/v1/consumers/${id}/mode`, { mode: "on" });
      expect(response.statusCode, response.body).toBe(200);
    }
  });

  it("session.switchable: Admin all, User Freigaben, Startpasswort und Leser leer", async () => {
    const { admin, jonas, user } = await plant();
    await admin("PUT", grantsOf(jonas.id), { assets: ["plug"] });
    const switchable = async (api: ReturnType<typeof client>) =>
      (await api("GET", "/api/v1/system/info")).json().session.switchable;
    expect(await switchable(admin)).toBe("all");
    expect(await switchable(user)).toEqual(["plug"]);
    const fresh = userSession(core!, { login: "mara", grants: ["plug"], passwordChange: true });
    expect(await switchable(client(core!, fresh.cookie))).toEqual([]);
    expect(await switchable(client(core!))).toEqual([]);
    const created = await admin("POST", "/api/v1/auth/tokens", { name: "r", scope: "read" });
    const read = bearer(core!, created.json().token);
    expect((await read("GET", "/api/v1/system/info")).json().session.switchable).toEqual([]);
  });
});

describe("Strategie-Ziele mit Freigabe", () => {
  const TARGET = "/api/v1/strategies/hello-worker/hello/targets";

  /** Core mit `hello-worker` (Strategie `hello`) und zwei geschalteten Verbrauchern */
  async function strategyCore() {
    core = await startTestCore();
    const cookie = await setupAdmin(core);
    const admin = client(core, cookie);
    const zip = Buffer.from(zipAddon(HELLO_DIST));
    await core.app.inject({
      ...{ method: "POST", url: "/api/v1/addons", payload: zip },
      headers: {
        ...SAME_ORIGIN,
        cookie: `voltgate_session=${cookie}`,
        "content-type": "application/zip",
      },
    });
    await admin("PUT", "/api/v1/addons/hello-worker/enabled", { enabled: true, confirm: true });
    await waitFor(() => core!.ctx.addons.host.isRunning("hello-worker"));
    for (const name of ["Heizstab", "Pumpe"]) {
      const body = { addon: "hello-worker", type: "hello-switch", name, config: {} };
      expect((await admin("POST", "/api/v1/devices", body)).statusCode).toBe(201);
    }
    seedHouse(core, [
      { id: "heizstab", device: "heizstab", function: "consumer", switchable: true },
      { id: "pumpe", device: "pumpe", function: "consumer", switchable: true },
    ]);
    const jonas = userSession(core, { grants: ["heizstab"] });
    return { admin, user: client(core, jonas.cookie) };
  }

  it("User setzen Ziele nur an freigegebenen Geräten, Tokens control nie", async () => {
    const { admin, user } = await strategyCore();
    const body = { enabled: true, config: { action: "force-off" } };
    const own = await user("PUT", `${TARGET}/heizstab`, body);
    expect(own.statusCode, own.body).toBe(200);
    const other = await user("PUT", `${TARGET}/pumpe`, body);
    expect(other.statusCode).toBe(403);
    expect(other.json().code).toBe("not-granted");
    const created = await admin("POST", "/api/v1/auth/tokens", { name: "ha", scope: "control" });
    const token = bearer(core!, created.json().token);
    expect((await token("PUT", `${TARGET}/heizstab`, body)).statusCode).toBe(403);
    expect(
      core!.logs.some((l) => l.includes("strategy target changed") && l.includes("by=jonas")),
    ).toBe(true);
  });
});
