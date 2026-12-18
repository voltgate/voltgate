import type { ConfigBackup, SiteNode } from "@voltgate/sdk/schema";
import { afterEach, describe, expect, it } from "vitest";
import {
  BUNDLED_DIR,
  HELLO_DIST,
  setupAdmin,
  startTestCore,
  zipAddon,
  type TestCore,
} from "../helpers.js";

const cores: TestCore[] = [];

afterEach(async () => {
  for (const c of cores.splice(0)) await c.stop();
});

type Method = "GET" | "POST" | "PUT";

/** Core mit Simulator und hello-worker; `dataDir` teilt `secret.key` mit einem anderen Core */
async function adminCore(dataDir?: string) {
  const c = await startTestCore({ bundledAddonsDir: BUNDLED_DIR, ...(dataDir ? { dataDir } : {}) });
  cores.push(c);
  const cookie = await setupAdmin(c);
  const headers = {
    cookie: `voltgate_session=${cookie}`,
    origin: "http://localhost:80",
    host: "localhost:80",
  };
  const api = (method: Method, url: string, payload?: object) =>
    c.app.inject({ method, url, headers, ...(payload ? { payload } : {}) });
  const installHello = () =>
    c.app.inject({
      method: "POST",
      url: "/api/v1/addons",
      headers: { ...headers, "content-type": "application/zip" },
      payload: Buffer.from(zipAddon(HELLO_DIST)),
    });
  return { core: c, api, installHello };
}

type Api = Awaited<ReturnType<typeof adminCore>>["api"];

/** Netz, PV und ein Messpunkt als Zähler des Kreises „Keller“, Raum im Keller, Netzgrenzen */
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
    const device = { addon: "simulator", type, name, config: {} };
    const res = await api("POST", "/api/v1/assets", {
      device,
      assets: [{ function: fn, name, room: "technik" }],
    });
    expect(res.statusCode, res.body).toBe(201);
  }
  const circuit = { name: "Keller", parent: null, maxCurrent: 25, maxPower: null, meter: "uv" };
  expect((await api("POST", "/api/v1/house/circuits", circuit)).statusCode).toBe(201);
  await api("PUT", "/api/v1/house/grid", { maxCurrent: 35 });
}

async function configure(api: Api) {
  await configureHouse(api);
  const settings = { values: { cloud: true, token: "geheim-token" } };
  expect((await api("PUT", "/api/v1/addons/hello-worker/settings", settings)).statusCode).toBe(200);
  await api("PUT", "/api/v1/control/settings", { reserve: 250, dryRun: false });
  await api("PUT", "/api/v1/settings/system", { timezone: "Europe/Berlin", retention1m: 30 });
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

describe("Backup der Konfiguration", () => {
  it("Export, leere Datenbank, Import: Anlage, Geräte, Settings und Secrets sind identisch", async () => {
    const a = await adminCore();
    await a.installHello();
    await configure(a.api);
    const exported = await a.api("GET", "/api/v1/backup/config");
    expect(exported.statusCode, exported.body).toBe(200);
    const backup = exported.json<ConfigBackup>();
    expect(backup).toMatchObject({ format: "voltgate-config", version: 2 });
    expect(backup.house).toMatchObject({ grid: { maxCurrent: 35 } });
    expect(backup.house?.circuits).toMatchObject([{ id: "keller", meter: "uv", maxCurrent: 25 }]);
    expect(backup.assets?.map((asset) => [asset.id, asset.room])).toEqual([
      ["netz", "technik"],
      ["pv", "technik"],
      ["uv", "technik"],
    ]);
    const hello = backup.addons.find((addon) => addon.id === "hello-worker");
    expect(String(hello?.settings.token)).toMatch(/^enc:v1:/);
    // Ende des Probelaufs liegt über das Präfix `control.` im Export
    expect(backup.settings["control.shadowEnded"]).toEqual(expect.any(Number));

    // Leere Datenbank, gleicher secret.key
    const b = await adminCore(a.core.ctx.config.dataDir);
    await b.installHello();
    const preview = await b.api("POST", "/api/v1/backup/config?preview=true", backup);
    expect(preview.statusCode, preview.body).toBe(200);
    expect(preview.json()).toMatchObject({
      ...{ applied: false, devices: 3, assets: 3, circuits: 1, dropped: [] },
      ...{ missingAddons: [], secretsReadable: true },
    });
    expect((await b.api("GET", "/api/v1/site")).json().nodes).toEqual([]);
    const imported = await b.api("POST", "/api/v1/backup/config", backup);
    expect(imported.json()).toMatchObject({ applied: true, restartRequired: true });
    const again = (await b.api("GET", "/api/v1/backup/config")).json<ConfigBackup>();
    expect(withoutCreated(again)).toEqual(withoutCreated(backup));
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
