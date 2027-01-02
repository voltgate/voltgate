import type {
  ConfigBackup,
  DeviceInfo,
  FeedInRate,
  HouseInfo,
  SiteNode,
} from "@voltgate/sdk/schema";
import { afterEach, describe, expect, it } from "vitest";
import {
  BUNDLED_DIR,
  HELLO_DIST,
  sessionCookie,
  setupAdmin,
  startTestCore,
  userSession,
  zipAddon,
  type TestCore,
} from "../helpers.js";

const cores: TestCore[] = [];

afterEach(async () => {
  for (const c of cores.splice(0)) await c.stop();
});

type Method = "GET" | "POST" | "PUT" | "DELETE";

const ORIGIN = { origin: "http://localhost:80", host: "localhost:80" };

/**
 * Core mit Simulator und hello-worker; `dataDir` teilt `secret.key` mit einem anderen Core.
 * `login` meldet neu an (z. B. nach dem Import der Version 3), `as` fragt mit einem anderen Cookie
 */
async function adminCore(dataDir?: string, password = "geheim123") {
  const c = await startTestCore({ bundledAddonsDir: BUNDLED_DIR, ...(dataDir ? { dataDir } : {}) });
  cores.push(c);
  const headers = { cookie: `voltgate_session=${await setupAdmin(c, password)}`, ...ORIGIN };
  const api = (method: Method, url: string, payload?: object) =>
    c.app.inject({ method, url, headers, ...(payload ? { payload } : {}) });
  const login = async (name: string, secret: string) => {
    const res = await c.app.inject({
      ...{ method: "POST", url: "/api/v1/auth/login", headers: ORIGIN },
      payload: { login: name, password: secret },
    });
    if (res.statusCode === 200) headers.cookie = `voltgate_session=${sessionCookie(res)}`;
    return res.statusCode;
  };
  const installHello = () =>
    c.app.inject({
      method: "POST",
      url: "/api/v1/addons",
      headers: { ...headers, "content-type": "application/zip" },
      payload: Buffer.from(zipAddon(HELLO_DIST)),
    });
  return { core: c, api, installHello, login };
}

type Api = Awaited<ReturnType<typeof adminCore>>["api"];

const FEED_IN = [
  { from: null, price: 7.7 },
  { from: "2029-06-01", price: 7.31 },
];

/** Netz, PV und ein Messpunkt als Zähler des Kreises „Keller“, Raum im Keller, Netzgrenzen, Vergütung */
async function configureHouse(api: Api) {
  await api("PUT", "/api/v1/house/floors", { count: 2, basement: true });
  const room = await api("POST", "/api/v1/house/rooms", {
    name: "Technik",
    floor: "kg",
    icon: "bolt",
  });
  expect(room.statusCode, room.body).toBe(201);
  for (const [name, type, fn] of [
    ["netz", "sim-grid", "grid"],
    ["pv", "sim-pv", "producer"],
    ["uv", "sim-house", "measurement"],
  ]) {
    // Der Messpunkt trägt erkannte Capabilities, Modell und Kennung (Roundtrip im Backup)
    const detected =
      name === "uv"
        ? { provides: ["meter.power@1"], model: "Simulator", identity: "SIM-HOUSE-0001" }
        : {};
    const device = { addon: "simulator", type, name, config: {}, ...detected };
    const res = await api("POST", "/api/v1/assets", {
      device,
      assets: [{ function: fn, name, room: "technik" }],
    });
    expect(res.statusCode, res.body).toBe(201);
  }
  const circuit = { name: "Keller", parent: null, maxCurrent: 25, maxPower: null, meter: "uv" };
  expect((await api("POST", "/api/v1/house/circuits", circuit)).statusCode).toBe(201);
  await api("PUT", "/api/v1/house/grid", { maxCurrent: 35 });
  expect((await api("PUT", "/api/v1/house/feed-in", { rates: FEED_IN })).statusCode).toBe(200);
}

async function configure(api: Api) {
  await configureHouse(api);
  const settings = { values: { cloud: true, token: "geheim-token" } };
  expect((await api("PUT", "/api/v1/addons/hello-worker/settings", settings)).statusCode).toBe(200);
  await api("PUT", "/api/v1/control/settings", { reserve: 250, dryRun: false });
  await api("PUT", "/api/v1/settings/system", { timezone: "Europe/Berlin", retention1m: 30 });
  const level = { level: "debug", duration: "permanent" };
  expect((await api("PUT", "/api/v1/system/log-level", level)).statusCode).toBe(200);
}

const simDevice = (id: string, type: string) => ({
  ...{ id, addon: "simulator", type, name: id, config: {}, enabled: true, created: 1 },
});

/** Backup der Version 1 (bis 0.6) mit Anlagenbaum; `x` hat kein Gerät */
function backupV1(): ConfigBackup {
  const node = (id: string, type: SiteNode["type"], parent: string | null, device?: string) => ({
    ...{ id, type, name: id.toUpperCase(), parent, settings: {} },
    ...(device ? { device, capability: "meter.power@1" } : {}),
  });
  return {
    ...{ format: "voltgate-config", version: 1, created: 1, coreVersion: "0.6.0", addons: [] },
    site: {
      nodes: [
        { ...node("netz", "grid", null, "netz"), settings: { maxPower: 11000 } },
        { ...node("keller", "circuit", "netz", "uv"), settings: { maxCurrent: 16 } },
        node("x", "consumer", "keller"),
        node("pv", "producer", "keller", "pv"),
      ],
    },
    devices: [
      simDevice("netz", "sim-grid"),
      simDevice("uv", "sim-house"),
      simDevice("pv", "sim-pv"),
    ],
    strategyTargets: [{ addon: "simulator", strategy: "s", node: "x", enabled: true, config: {} }],
    settings: { "control.consumers": { x: { mode: "off" } }, "control.order": ["x"] },
  };
}

const withoutCreated = ({ created: _created, ...rest }: ConfigBackup) => rest;

/** Backup ohne die Felder der Version 3 */
const withoutUsers = ({
  users: _users,
  grants: _grants,
  favorites: _favorites,
  tokens: _tokens,
  dashboards: _dashboards,
  ...rest
}: ConfigBackup) => rest;

describe("Backup der Konfiguration", () => {
  it("Export, leere Datenbank, Import: Anlage, Geräte, Settings und Secrets sind identisch", async () => {
    const a = await adminCore();
    await a.installHello();
    await configure(a.api);
    const exported = await a.api("GET", "/api/v1/backup/config");
    expect(exported.statusCode, exported.body).toBe(200);
    const backup = exported.json<ConfigBackup>();
    expect(backup).toMatchObject({ format: "voltgate-config", version: 3 });
    expect(backup.house).toMatchObject({ grid: { maxCurrent: 35 }, feedIn: FEED_IN });
    expect(backup.house?.circuits).toMatchObject([{ id: "keller", meter: "uv", maxCurrent: 25 }]);
    expect(backup.assets?.map((asset) => [asset.id, asset.room])).toEqual([
      ["netz", "technik"],
      ["pv", "technik"],
      ["uv", "technik"],
    ]);
    const hello = backup.addons.find((addon) => addon.id === "hello-worker");
    expect(String(hello?.settings.token)).toMatch(/^enc:v1:/);
    expect(backup.devices.find((device) => device.id === "uv")).toMatchObject({
      provides: ["meter.power@1"],
      model: "Simulator",
      identity: "SIM-HOUSE-0001",
      identityConfirmed: true,
    });
    expect(backup.devices.find((device) => device.id === "pv")).not.toHaveProperty("provides");
    // Ende des Schattenbetriebs liegt über das Präfix `control.` im Export
    expect(backup.settings["control.shadowEnded"]).toEqual(expect.any(Number));
    // Der Log-Level gehört zur Anlage, nicht ins Backup (→ ADR-038)
    expect(Object.keys(backup.settings).filter((key) => key.startsWith("diagnostics."))).toEqual(
      [],
    );

    // Leere Datenbank, gleicher secret.key
    const b = await adminCore(a.core.ctx.config.dataDir);
    await b.installHello();
    const preview = await b.api("POST", "/api/v1/backup/config?preview=true", backup);
    expect(preview.statusCode, preview.body).toBe(200);
    expect(preview.json()).toMatchObject({
      ...{ applied: false, devices: 3, assets: 3, circuits: 1, dropped: [] },
      ...{ missingAddons: [], users: 1, tokens: 0, secretsReadable: true },
    });
    expect((await b.api("GET", "/api/v1/site")).json().nodes).toEqual([]);
    const imported = await b.api("POST", "/api/v1/backup/config", backup);
    expect(imported.json()).toMatchObject({ applied: true, restartRequired: true });
    // Benutzer ersetzt, Sitzungen beendet: neu anmelden
    expect(await b.login("admin", "geheim123")).toBe(200);
    const again = (await b.api("GET", "/api/v1/backup/config")).json<ConfigBackup>();
    expect(withoutCreated(again)).toEqual(withoutCreated(backup));
    const uv = (await b.api("GET", "/api/v1/devices/uv")).json<{ device: DeviceInfo }>();
    expect(uv.device.identity).toEqual({
      value: "SIM-HOUSE-0001",
      confirmed: true,
      mismatch: null,
    });
  });

  it("Vergütung: ohne Feld (älteres Backup) leer, ungültige Sätze ändern nichts", async () => {
    const a = await adminCore();
    await configureHouse(a.api);
    const backup = (await a.api("GET", "/api/v1/backup/config")).json<ConfigBackup>();
    const feedIn = async () => (await a.api("GET", "/api/v1/house")).json<HouseInfo>().feedIn;
    // Ohne Sätze fehlt das Feld im JSON wie in älteren Backups
    const withRates = (feedIn?: FeedInRate[]) => ({
      ...backup,
      house: { ...backup.house!, rooms: [], feedIn },
    });

    const invalid = withRates([FEED_IN[0], FEED_IN[1], FEED_IN[1]]);
    const assets = invalid.assets!.map((asset) => ({ ...asset, room: null }));
    const refused = await a.api("POST", "/api/v1/backup/config", { ...invalid, assets });
    expect(refused.statusCode, refused.body).toBe(422);
    expect(refused.json().code).toBe("feed-in-date-duplicate");
    const after = (await a.api("GET", "/api/v1/backup/config")).json<ConfigBackup>();
    expect(withoutCreated(after)).toEqual(withoutCreated(backup));

    const old = { ...withRates(), assets };
    const imported = await a.api("POST", "/api/v1/backup/config", old);
    expect(imported.statusCode, imported.body).toBe(200);
    expect(await a.login("admin", "geheim123")).toBe(200);
    expect(await feedIn()).toEqual([]);
  });

  it("Import ohne Kennung: Verbindung bleibt ohne Kennung", async () => {
    const a = await adminCore();
    await configureHouse(a.api);
    const backup = (await a.api("GET", "/api/v1/backup/config")).json<ConfigBackup>();
    const devices = backup.devices.map(({ identity: _i, identityConfirmed: _c, ...rest }) => rest);
    const b = await adminCore(a.core.ctx.config.dataDir);
    const imported = await b.api("POST", "/api/v1/backup/config", { ...backup, devices });
    expect(imported.statusCode, imported.body).toBe(200);
    expect(await b.login("admin", "geheim123")).toBe(200);
    // Bis zum Neustart kennt der Simulator die Verbindungen nicht und meldet keine Kennung
    for (const id of ["netz", "pv", "uv"]) {
      const info = (await b.api("GET", `/api/v1/devices/${id}`)).json<{ device: DeviceInfo }>();
      expect(info.device.identity, id).toBeNull();
    }
  });

  it("Version 1: Umwandlung wie die Migration, über eine Anlage mit Kreis-Zähler", async () => {
    const b = await adminCore();
    await configureHouse(b.api);
    const preview = await b.api("POST", "/api/v1/backup/config?preview=true", backupV1());
    expect(preview.json()).toMatchObject({ assets: 3, circuits: 1, dropped: ["x"], devices: 3 });
    const imported = await b.api("POST", "/api/v1/backup/config", backupV1());
    expect(imported.statusCode, imported.body).toBe(200);
    const backup = (await b.api("GET", "/api/v1/backup/config")).json<ConfigBackup>();
    expect(backup.house).toMatchObject({
      floors: [{ id: "eg", level: 0, name: null }],
      rooms: [],
      circuits: [{ id: "keller", meter: "keller-meter", maxCurrent: 16 }],
      grid: { maxPower: 11000 },
    });
    expect(backup.assets?.map((a) => [a.id, a.device, a.function, a.circuit])).toEqual([
      ["netz", "netz", "grid", null],
      ["keller-meter", "uv", "measurement", null],
      ["pv", "pv", "producer", "keller"],
    ]);
    // Einträge des verworfenen Knotens `x` sind bereinigt
    expect(backup.settings["control.consumers"]).toEqual({});
    expect(backup.settings["control.order"]).toEqual([]);
    expect(backup.strategyTargets).toEqual([]);
  });

  it("„Halten, solange läuft“ verliert Verbraucher nicht installierter Addons", async () => {
    const a = await adminCore();
    for (const [name, type, fn] of [
      ["Akku", "sim-battery", "storage"],
      ["Wallbox", "sim-charger", "consumer"],
    ]) {
      const device = { addon: "simulator", type, name, config: {} };
      const res = await a.api("POST", "/api/v1/assets", {
        device,
        assets: [{ function: fn, name }],
      });
      expect(res.statusCode, res.body).toBe(201);
    }
    const exported = (await a.api("GET", "/api/v1/backup/config")).json<ConfigBackup>();
    const plug = { ...simDevice("plugdev", "hello-plug"), addon: "hello-worker" };
    const assets = (exported.assets ?? []).map((asset) =>
      asset.id === "akku" ? { ...asset, settings: { holdWhile: ["wallbox", "plug"] } } : asset,
    );
    const foreign = { ...assets[1], id: "plug", device: "plugdev", name: "Plug" };
    const backup = {
      ...exported,
      devices: [...exported.devices, plug],
      assets: [...assets, foreign],
    };
    const b = await adminCore(a.core.ctx.config.dataDir);
    const imported = await b.api("POST", "/api/v1/backup/config", backup);
    expect(imported.statusCode, imported.body).toBe(200);
    expect(await b.login("admin", "geheim123")).toBe(200);
    const akku = (await b.api("GET", "/api/v1/assets/akku")).json();
    expect(akku.settings).toEqual({ holdWhile: ["wallbox"] });
  });

  it("Benachrichtigungen je Gerät: Roundtrip, ohne Feld Vorgaben, fehlende Geräte entfallen", async () => {
    const a = await adminCore();
    for (const [name, type] of [
      ["Trockner", "sim-switch"],
      ["Wallbox", "sim-charger"],
    ]) {
      const device = { addon: "simulator", type, name, config: {} };
      const assets = [{ function: "consumer", name }];
      expect((await a.api("POST", "/api/v1/assets", { device, assets })).statusCode).toBe(201);
    }
    const url = "/api/v1/assets/trockner/notifications";
    await a.api("PUT", `${url}/rules/finished`, { mode: "once" });
    await a.api("PUT", `${url}/run`, { threshold: 4, delay: 12 });
    const backup = (await a.api("GET", "/api/v1/backup/config")).json<ConfigBackup>();
    const stored = { asset: "trockner", rules: { finished: "once" }, threshold: 4, delay: 12 };
    expect(backup.notifications).toEqual([stored]);

    const b = await adminCore(a.core.ctx.config.dataDir);
    const plug = { ...simDevice("plugdev", "hello-plug"), addon: "hello-worker" };
    const foreign = { ...backup.assets![0], id: "plug", device: "plugdev", name: "Plug" };
    const withForeign = {
      ...backup,
      devices: [...backup.devices, plug],
      assets: [...backup.assets!, foreign],
      notifications: [stored, { ...stored, asset: "plug" }],
    };
    const imported = await b.api("POST", "/api/v1/backup/config", withForeign);
    expect(imported.statusCode, imported.body).toBe(200);
    expect(await b.login("admin", "geheim123")).toBe(200);
    const after = (await b.api("GET", "/api/v1/backup/config")).json<ConfigBackup>();
    expect(after.notifications).toEqual([stored]);

    const old = { ...backup };
    delete old.notifications;
    expect((await b.api("POST", "/api/v1/backup/config", old)).statusCode).toBe(200);
    expect(await b.login("admin", "geheim123")).toBe(200);
    const read = (await b.api("GET", url)).json();
    expect(read.rules).toContainEqual({ kind: "finished", mode: "off" });
    expect(read.run).toMatchObject({ threshold: 10, delay: 5 });
  });

  it("älteres Backup: Reserve aus „Netzladen nach Prognose“ kommt an den Speicher", async () => {
    const a = await adminCore();
    const device = { addon: "simulator", type: "sim-battery", name: "Akku", config: {} };
    const res = await a.api("POST", "/api/v1/assets", {
      device,
      assets: [{ function: "storage", name: "Akku" }],
    });
    expect(res.statusCode, res.body).toBe(201);
    const exported = (await a.api("GET", "/api/v1/backup/config")).json<ConfigBackup>();
    const old = {
      ...{ addon: "strategy-battery", strategy: "forecast", node: "akku", enabled: true },
      config: { maxSoc: 80, reserveSoc: 25, efficiency: 90 },
    };
    const b = await adminCore(a.core.ctx.config.dataDir);
    const backup = { ...exported, strategyTargets: [old] };
    const imported = await b.api("POST", "/api/v1/backup/config", backup);
    expect(imported.statusCode, imported.body).toBe(200);
    expect(await b.login("admin", "geheim123")).toBe(200);
    const after = (await b.api("GET", "/api/v1/backup/config")).json<ConfigBackup>();
    expect(after.assets?.find((each) => each.id === "akku")?.settings).toEqual({ reserveSoc: 25 });
    expect(after.strategyTargets).toEqual([{ ...old, config: { maxSoc: 80 } }]);
  });

  it("älteres Backup: Liste von „Batterie“ an den Speicher, Verbraucher-Ziel wird socSwitch, Log", async () => {
    const a = await adminCore();
    for (const [type, name, fn] of [
      ["sim-battery", "Akku", "storage"],
      ["sim-charger", "Wallbox", "consumer"],
    ] as const) {
      const device = { addon: "simulator", type, name, config: {} };
      const res = await a.api("POST", "/api/v1/assets", {
        device,
        assets: [{ function: fn, name }],
      });
      expect(res.statusCode, res.body).toBe(201);
    }
    const exported = (await a.api("GET", "/api/v1/backup/config")).json<ConfigBackup>();
    const old = (node: string, config: object) => ({
      ...{ addon: "strategy-battery", strategy: "battery", node, enabled: true, config },
    });
    const backup = {
      ...exported,
      addons: exported.addons.map((addon) =>
        addon.id === "strategy-battery" ? { ...addon, enabled: true } : addon,
      ),
      strategyTargets: [
        old("akku", { holdWhile: ["wallbox"], priceLimit: 10 }),
        old("wallbox", { onAboveSoc: 80 }),
      ],
    };
    const b = await adminCore(a.core.ctx.config.dataDir);
    const imported = await b.api("POST", "/api/v1/backup/config", backup);
    expect(imported.statusCode, imported.body).toBe(200);
    expect(imported.json()).not.toHaveProperty("notes");
    expect(b.core.logs.join("\n")).toMatch(/msg="hold list moved" storage=akku consumers=wallbox/);
    expect(await b.login("admin", "geheim123")).toBe(200);
    const after = (await b.api("GET", "/api/v1/backup/config")).json<ConfigBackup>();
    expect(after.assets?.find((each) => each.id === "akku")?.settings).toEqual({
      holdWhile: ["wallbox"],
    });
    expect(after.strategyTargets).toEqual(
      expect.arrayContaining([
        old("akku", { priceLimit: 10 }),
        { ...old("wallbox", { onAboveSoc: 80 }), strategy: "socSwitch" },
      ]),
    );
  });

  it("Vorschau: fehlende Addons und fremder Schlüssel", async () => {
    const a = await adminCore();
    await a.installHello();
    await configure(a.api);
    const backup = (await a.api("GET", "/api/v1/backup/config")).json<ConfigBackup>();
    const other = await adminCore();
    const preview = (await other.api("POST", "/api/v1/backup/config?preview=true", backup)).json();
    expect(preview.missingAddons).toEqual([{ id: "hello-worker", version: expect.any(String) }]);
    expect(preview.secretsReadable).toBe(false);
    const future = await other.api("POST", "/api/v1/backup/config", { ...backup, version: 99 });
    expect(future.statusCode).toBe(422);
    expect(future.json().code).toBe("backup-version");
  });
});

type AdminCore = Awaited<ReturnType<typeof adminCore>>;

/**
 * Haus, User `jonas` mit Freigaben pv und uv, Favoriten des Admins uv, pv, Anordnung der Kennzahlen
 * und ein Admin-Token
 */
async function configureUsers(a: AdminCore) {
  await configureHouse(a.api);
  const jonas = userSession(a.core, { grants: ["pv", "uv"] });
  for (const asset of ["uv", "pv"]) {
    expect((await a.api("PUT", `/api/v1/favorites/${asset}`)).statusCode).toBe(200);
  }
  const layout = await a.api("PUT", "/api/v1/dashboard", { kpis: ["grid", "pv"] });
  expect(layout.statusCode, layout.body).toBe(200);
  const created = await a.api("POST", "/api/v1/auth/tokens", {
    name: "Home Assistant",
    scope: "admin",
  });
  expect(created.statusCode, created.body).toBe(201);
  return { jonas, token: created.json<{ token: string }>().token };
}

const bearer = (core: AdminCore, token: string) =>
  core.core.app.inject({
    url: "/api/v1/backup/config",
    headers: { authorization: `Bearer ${token}` },
  });

const grantsOf = async (core: AdminCore, login: string) => {
  const users = (await core.api("GET", "/api/v1/users")).json<{
    users: { login: string; grants: string[] }[];
  }>().users;
  return users.find((user) => user.login === login)?.grants;
};

const favorites = async (core: AdminCore) =>
  (await core.api("GET", "/api/v1/favorites")).json<{ assets: string[] }>().assets;

describe("Backup Version 3: Benutzer, Freigaben, Favoriten und Tokens", () => {
  it("Export mit Hashes ohne Sitzungen, Roundtrip in einen frischen Core", async () => {
    const a = await adminCore(undefined, "altes-passwort1");
    const { token } = await configureUsers(a);
    const backup = (await a.api("GET", "/api/v1/backup/config")).json<ConfigBackup>();
    expect(backup.users).toEqual([
      expect.objectContaining({ login: "admin", role: "admin", passwordChange: false }),
      expect.objectContaining({ login: "jonas", role: "user", passwordHash: "-" }),
    ]);
    expect(backup.users?.[0].passwordHash).toMatch(/^scrypt\$/);
    expect(backup.grants).toEqual([
      { user: "jonas", asset: "pv" },
      { user: "jonas", asset: "uv" },
    ]);
    expect(backup.favorites).toEqual([
      { user: "admin", asset: "uv" },
      { user: "admin", asset: "pv" },
    ]);
    expect(backup.tokens).toEqual([
      expect.objectContaining({ name: "Home Assistant", scope: "admin", createdBy: "admin" }),
    ]);
    expect(backup.tokens?.[0].hash).toMatch(/^[0-9a-f]{64}$/);
    expect(backup.dashboards).toEqual([
      {
        user: "admin",
        layout: { kpis: ["grid", "pv"], main: [], cards: [], devices: [], cardOptions: {} },
      },
    ]);
    expect(backup).not.toHaveProperty("sessions");
    expect(JSON.stringify(backup)).not.toContain("lastLogin");

    const b = await adminCore();
    const user = userSession(b.core);
    const preview = await b.api("POST", "/api/v1/backup/config?preview=true", backup);
    expect(preview.json()).toMatchObject({ users: 2, tokens: 1 });
    const imported = await b.api("POST", "/api/v1/backup/config", backup);
    expect(imported.statusCode, imported.body).toBe(200);
    // Alle Sitzungen sind beendet, auch die des Users
    expect((await b.api("GET", "/api/v1/users")).statusCode).toBe(401);
    const userInfo = await b.core.app.inject({
      url: "/api/v1/favorites",
      cookies: { voltgate_session: user.cookie },
    });
    expect(userInfo.json()).toMatchObject({ owner: "admin" });
    expect(await b.login("admin", "geheim123")).toBe(401);
    expect(await b.login("admin", "altes-passwort1")).toBe(200);
    expect((await bearer(b, token)).statusCode).toBe(200);
    expect(await grantsOf(b, "jonas")).toEqual(["pv", "uv"]);
    expect(await favorites(b)).toEqual(["uv", "pv"]);
    expect((await b.api("GET", "/api/v1/dashboard")).json().kpis).toEqual(["grid", "pv"]);
  });

  it("Version 2 lässt Benutzer und Tokens, behält Freigaben und Favoriten für Geräte im Backup", async () => {
    const b = await adminCore();
    const { token } = await configureUsers(b);
    const current = (await b.api("GET", "/api/v1/backup/config")).json<ConfigBackup>();
    const rest = withoutUsers(current);
    const v2: ConfigBackup = {
      ...rest,
      version: 2,
      assets: rest.assets?.filter((asset) => asset.id !== "uv"),
    };
    const preview = await b.api("POST", "/api/v1/backup/config?preview=true", v2);
    expect(preview.json()).toMatchObject({ users: null, tokens: null });
    const imported = await b.api("POST", "/api/v1/backup/config", v2);
    expect(imported.statusCode, imported.body).toBe(200);
    // Sitzung, Benutzer und Token bleiben
    expect(await grantsOf(b, "jonas")).toEqual(["pv"]);
    expect(await favorites(b)).toEqual(["pv"]);
    expect((await bearer(b, token)).statusCode).toBe(200);
  });

  it("Ohne Admin 422 in Vorschau und Import, doppelte Anmeldenamen 422, User-Sitzung 403", async () => {
    const a = await adminCore();
    const backup = (await a.api("GET", "/api/v1/backup/config")).json<ConfigBackup>();
    const noAdmin = { ...backup, users: [{ ...backup.users![0], role: "user" as const }] };
    for (const url of ["/api/v1/backup/config?preview=true", "/api/v1/backup/config"]) {
      const res = await a.api("POST", url, noAdmin);
      expect(res.statusCode).toBe(422);
      expect(res.json().code).toBe("backup-no-admin");
    }
    const twice = { ...backup, users: [backup.users![0], { ...backup.users![0], login: "Admin" }] };
    const duplicate = await a.api("POST", "/api/v1/backup/config", twice);
    expect(duplicate.statusCode).toBe(422);
    expect(duplicate.json()).toMatchObject({ code: "backup-invalid", details: { field: "users" } });
    const token = {
      name: "x",
      scope: "read" as const,
      hash: "a".repeat(64),
      createdBy: null,
      created: 1,
    };
    const tokens = await a.api("POST", "/api/v1/backup/config", {
      ...backup,
      tokens: [token, token],
    });
    expect(tokens.json()).toMatchObject({ code: "backup-invalid", details: { token: "x" } });
    expect(tokens.body).not.toContain("a".repeat(64));
    // Nichts geändert: die Sitzung gilt weiter
    expect((await a.api("GET", "/api/v1/users")).statusCode).toBe(200);
    const user = userSession(a.core);
    for (const url of ["/api/v1/backup/config?preview=true", "/api/v1/backup/config"]) {
      const res = await a.core.app.inject({
        ...{ method: "POST", url, payload: backup },
        headers: { cookie: `voltgate_session=${user.cookie}`, ...ORIGIN },
      });
      expect(res.statusCode).toBe(403);
    }
  });

  it("Freigaben und Favoriten auf unbekannte Geräte oder Benutzer entfallen", async () => {
    const a = await adminCore();
    await configureHouse(a.api);
    userSession(a.core);
    const backup = (await a.api("GET", "/api/v1/backup/config")).json<ConfigBackup>();
    const imported = await a.api("POST", "/api/v1/backup/config", {
      ...backup,
      grants: [
        { user: "jonas", asset: "gibts-nicht" },
        { user: "niemand", asset: "pv" },
        { user: "jonas", asset: "pv" },
      ],
      favorites: [{ user: "admin", asset: "gibts-nicht" }],
    });
    expect(imported.statusCode, imported.body).toBe(200);
    expect(await a.login("admin", "geheim123")).toBe(200);
    expect(await grantsOf(a, "jonas")).toEqual(["pv"]);
    expect(await favorites(a)).toEqual([]);
  });
});
