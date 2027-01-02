import type { HouseInfo, Site } from "@voltgate/sdk/schema";
import { afterEach, describe, expect, it } from "vitest";
import { BUNDLED_DIR, setupAdmin, startTestCore, type TestCore } from "../helpers.js";

let core: TestCore | undefined;

afterEach(async () => {
  await core?.stop();
  core = undefined;
});

type Method = "GET" | "POST" | "PUT" | "DELETE";
const SAME_ORIGIN = { origin: "http://localhost:80", host: "localhost:80" };

async function adminCore() {
  core = await startTestCore({ bundledAddonsDir: BUNDLED_DIR });
  const c = core;
  const cookie = await setupAdmin(c);
  const headers = { cookie: `voltgate_session=${cookie}`, ...SAME_ORIGIN };
  const api = (method: Method, url: string, payload?: object) =>
    c.app.inject({ method, url, headers, ...(payload ? { payload } : {}) });
  const created = await api("POST", "/api/v1/auth/tokens", { name: "ha", scope: "control" });
  const bearer = { authorization: `Bearer ${created.json().token}` };
  const control = (method: Method, url: string, payload?: object) =>
    c.app.inject({ method, url, headers: bearer, ...(payload ? { payload } : {}) });
  return { core: c, api, control };
}

type Api = Awaited<ReturnType<typeof adminCore>>["api"];

const house = async (api: Api) => (await api("GET", "/api/v1/house")).json<HouseInfo>();

const circuitBody = (name: string, extra: object = {}) => ({
  ...{ name, parent: null, maxCurrent: null, maxPower: null, meter: null },
  ...extra,
});

describe("Haus-API", () => {
  it("Etagen: Anzahl, Keller, Namen; nur leere werden entfernt", async () => {
    const { api } = await adminCore();
    expect((await house(api)).floors).toEqual([{ id: "eg", level: 0, name: null }]);
    const floors = await api("PUT", "/api/v1/house/floors", { count: 3, basement: true });
    expect(floors.statusCode, floors.body).toBe(200);
    expect((await house(api)).floors.map((f) => [f.id, f.level])).toEqual([
      ["kg", -1],
      ["eg", 0],
      ["og", 1],
    ]);
    const invalid = await api("PUT", "/api/v1/house/floors", { count: 1, basement: true });
    expect(invalid.statusCode).toBe(422);
    expect(invalid.json().code).toBe("floors-invalid");

    const renamed = await api("PUT", "/api/v1/house/floors/og", { name: "Dachgeschoss" });
    expect(renamed.json()).toMatchObject({ id: "og", name: "Dachgeschoss" });
    expect((await api("PUT", "/api/v1/house/floors/og9", { name: "X" })).json().code).toBe(
      "floor-not-found",
    );
    const room = { name: "Bad", floor: "og", icon: "drop" };
    expect((await api("POST", "/api/v1/house/rooms", room)).statusCode).toBe(201);
    // Ohne Keller: der leere Keller entfällt, das Obergeschoss mit Raum nicht
    const refused = await api("PUT", "/api/v1/house/floors", { count: 1, basement: false });
    expect(refused.statusCode).toBe(409);
    expect(refused.json()).toMatchObject({ code: "floor-not-empty", details: { id: "og" } });
    await api("PUT", "/api/v1/house/floors", { count: 2, basement: false });
    expect((await house(api)).floors.map((f) => f.id)).toEqual(["eg", "og"]);
  });

  it("Räume: eindeutige Namen, Etage vorhanden, nur ohne Geräte löschen", async () => {
    const { api } = await adminCore();
    const created = await api("POST", "/api/v1/house/rooms", {
      ...{ name: "Küche", floor: "eg", icon: "dish" },
    });
    expect(created.statusCode).toBe(201);
    expect(created.json()).toMatchObject({ id: "kuche", name: "Küche", floor: "eg", sort: 0 });
    const twice = await api("POST", "/api/v1/house/rooms", {
      name: "küche",
      floor: null,
      icon: "home",
    });
    expect(twice.statusCode).toBe(409);
    expect(twice.json().code).toBe("room-exists");
    const noFloor = await api("POST", "/api/v1/house/rooms", {
      name: "Bad",
      floor: "kg",
      icon: "home",
    });
    expect(noFloor.json().code).toBe("floor-not-found");
    const changed = await api("PUT", "/api/v1/house/rooms/kuche", {
      ...{ name: "Küche", floor: "eg", icon: "lamp" },
    });
    expect(changed.json()).toMatchObject({ id: "kuche", icon: "lamp" });

    const device = { addon: "simulator", type: "sim-switch", name: "Herd", config: {} };
    const asset = { function: "consumer", name: "Herd", room: "kuche" };
    expect((await api("POST", "/api/v1/assets", { device, assets: [asset] })).statusCode).toBe(201);
    const refused = await api("DELETE", "/api/v1/house/rooms/kuche");
    expect(refused.statusCode).toBe(409);
    expect(refused.json().code).toBe("room-not-empty");
    await api("DELETE", "/api/v1/assets/herd");
    expect((await api("DELETE", "/api/v1/house/rooms/kuche")).statusCode).toBe(200);
    expect((await api("DELETE", "/api/v1/house/rooms/kuche")).json().code).toBe("room-not-found");
  });

  it("Kreise: Eltern ohne Zyklus, Zähler nur freie Messpunkte, nur leer löschen", async () => {
    const { api } = await adminCore();
    const garage = await api(
      "POST",
      "/api/v1/house/circuits",
      circuitBody("Garage", { maxPower: 11000 }),
    );
    expect(garage.statusCode, garage.body).toBe(201);
    const sub = await api(
      "POST",
      "/api/v1/house/circuits",
      circuitBody("Box", { parent: "garage" }),
    );
    expect(sub.json()).toMatchObject({ id: "box", parent: "garage" });
    const cycle = await api(
      "PUT",
      "/api/v1/house/circuits/garage",
      circuitBody("Garage", { parent: "box" }),
    );
    expect(cycle.statusCode).toBe(422);
    expect(cycle.json().code).toBe("circuit-cycle");
    const missing = await api(
      "POST",
      "/api/v1/house/circuits",
      circuitBody("X", { parent: "weg" }),
    );
    expect(missing.json().code).toBe("circuit-not-found");

    const assets = await api("POST", "/api/v1/assets", {
      device: { addon: "simulator", type: "sim-house", name: "UV", config: {} },
      assets: [{ function: "measurement", name: "UV" }],
    });
    expect(assets.statusCode, assets.body).toBe(201);
    await api("POST", "/api/v1/assets", {
      device: { addon: "simulator", type: "sim-pv", name: "PV", config: {} },
      assets: [{ function: "producer", name: "PV", circuit: "box" }],
    });
    for (const meter of ["pv", "weg"]) {
      const invalid = await api(
        "PUT",
        "/api/v1/house/circuits/garage",
        circuitBody("Garage", { meter }),
      );
      expect(invalid.json().code).toBe("meter-invalid");
    }
    const metered = await api(
      "PUT",
      "/api/v1/house/circuits/garage",
      circuitBody("Garage", { meter: "uv" }),
    );
    expect(metered.json()).toMatchObject({ meter: "uv", maxPower: null });
    const taken = await api(
      "PUT",
      "/api/v1/house/circuits/box",
      circuitBody("Box", { parent: "garage", meter: "uv" }),
    );
    expect(taken.json().code).toBe("meter-invalid");
    // Ein Zähler kann seine Funktion nicht wechseln
    const fn = await api("PUT", "/api/v1/assets/uv", { function: "producer", name: "UV" });
    expect(fn.json().code).toBe("meter-invalid");

    for (const id of ["garage", "box"]) {
      const refused = await api("DELETE", `/api/v1/house/circuits/${id}`);
      expect(refused.statusCode).toBe(409);
      expect(refused.json().code).toBe("circuit-not-empty");
    }
    // Mit dem Gerät verschwindet auch der Zähler-Verweis
    await api("DELETE", "/api/v1/assets/uv");
    expect((await house(api)).circuits.find((c) => c.id === "garage")?.meter).toBeNull();
    await api("DELETE", "/api/v1/assets/pv");
    expect((await api("DELETE", "/api/v1/house/circuits/box")).statusCode).toBe(200);
    expect((await api("DELETE", "/api/v1/house/circuits/garage")).statusCode).toBe(200);
  });

  it("Netzgrenzen; jede Änderung veröffentlicht den abgeleiteten Baum", async () => {
    const { api, core: c } = await adminCore();
    const published: Site[] = [];
    const unsubscribe = c.ctx.events.subscribe("site", (site) => published.push(site as Site));
    const grid = await api("PUT", "/api/v1/house/grid", { maxCurrent: 35 });
    expect(grid.json()).toEqual({ maxCurrent: 35 });
    expect(published.at(-1)?.nodes).toEqual([
      {
        id: "grid",
        type: "grid",
        name: "Netzanschluss",
        parent: null,
        settings: { maxCurrent: 35 },
      },
    ]);
    await api("POST", "/api/v1/house/circuits", circuitBody("Garage"));
    expect(published.at(-1)?.nodes.map((n) => n.id)).toEqual(["grid", "garage"]);
    await api("DELETE", "/api/v1/house/circuits/garage");
    await api("PUT", "/api/v1/house/grid", {});
    expect(published.at(-1)?.nodes).toEqual([]);
    expect((await api("GET", "/api/v1/house")).json().grid).toEqual({});
    unsubscribe();
  });

  describe("Vergütung für Einspeisung", () => {
    const URL = "/api/v1/house/feed-in";
    const START = { from: null, price: 7.7 };
    const LATER = { from: "2029-06-01", price: 7.31 };

    it("speichert sortiert, leert und lässt den Anlagenbaum unverändert", async () => {
      const { api } = await adminCore();
      await api("PUT", "/api/v1/house/grid", { maxCurrent: 35 });
      const tree = (await api("GET", "/api/v1/site")).json<Site>();
      expect((await house(api)).feedIn).toEqual([]);
      const last = { from: "2031-01-01", price: 0 };
      const saved = await api("PUT", URL, { rates: [last, LATER, START] });
      expect(saved.statusCode, saved.body).toBe(200);
      expect(saved.json()).toEqual({ rates: [START, LATER, last] });
      expect(await house(api)).toMatchObject({
        feedIn: [START, LATER, last],
        grid: { maxCurrent: 35 },
      });
      expect((await api("GET", "/api/v1/site")).json()).toEqual(tree);
      expect((await api("PUT", URL, { rates: [] })).json()).toEqual({ rates: [] });
      expect((await house(api)).feedIn).toEqual([]);
    });

    it.each([
      ["feed-in-start-missing", [LATER], {}],
      ["feed-in-date-duplicate", [START, LATER, { ...LATER, price: 6 }], { from: LATER.from }],
      ["feed-in-date-duplicate", [START, START], { from: null }],
      ["feed-in-date-invalid", [START, { from: "2029-02-31", price: 7 }], { from: "2029-02-31" }],
    ])("422 %s, die alten Sätze bleiben", async (code, rates, details) => {
      const { api } = await adminCore();
      await api("PUT", URL, { rates: [START] });
      const refused = await api("PUT", URL, { rates });
      expect(refused.statusCode).toBe(422);
      expect(refused.json()).toMatchObject({ code, details });
      expect((await house(api)).feedIn).toEqual([START]);
    });

    it.each([-1, 101])("400 bei %d ct", async (price) => {
      const { api } = await adminCore();
      expect((await api("PUT", URL, { rates: [{ from: null, price }] })).statusCode).toBe(400);
    });

    it("lesen mit read, ändern nicht mit control", async () => {
      const { api, control } = await adminCore();
      await api("PUT", URL, { rates: [START] });
      const created = await api("POST", "/api/v1/auth/tokens", { name: "r", scope: "read" });
      const headers = { authorization: `Bearer ${created.json().token}` };
      const read = await core!.app.inject({ method: "GET", url: "/api/v1/house", headers });
      expect(read.json<HouseInfo>().feedIn).toEqual([START]);
      expect((await control("PUT", URL, { rates: [] })).statusCode).toBe(403);
    });
  });

  it("read darf lesen, control nicht ändern", async () => {
    const { control } = await adminCore();
    expect((await control("GET", "/api/v1/house")).statusCode).toBe(200);
    const writes: [Method, string, object?][] = [
      ["PUT", "/api/v1/house/grid", { maxCurrent: 35 }],
      ["PUT", "/api/v1/house/floors", { count: 2, basement: false }],
      ["PUT", "/api/v1/house/floors/eg", { name: "Unten" }],
      ["POST", "/api/v1/house/rooms", { name: "Bad", floor: null, icon: "home" }],
      ["PUT", "/api/v1/house/rooms/bad", { name: "Bad", floor: null, icon: "home" }],
      ["DELETE", "/api/v1/house/rooms/bad"],
      ["POST", "/api/v1/house/circuits", circuitBody("Garage")],
      ["PUT", "/api/v1/house/circuits/garage", circuitBody("Garage")],
      ["DELETE", "/api/v1/house/circuits/garage"],
    ];
    for (const [method, url, payload] of writes)
      expect((await control(method, url, payload)).statusCode, `${method} ${url}`).toBe(403);
  });
});
