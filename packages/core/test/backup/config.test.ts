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

const node = (id: string, type: SiteNode["type"], parent: string | null): SiteNode => ({
  ...{ id, type, name: id, parent, settings: {} },
  ...{ device: id, capability: "meter.power@1" },
});

async function configure(api: Awaited<ReturnType<typeof adminCore>>["api"]) {
  for (const [id, type] of [
    ["netz", "sim-grid"],
    ["pv", "sim-pv"],
  ]) {
    const res = await api("POST", "/api/v1/devices", {
      addon: "simulator",
      type,
      name: id,
      config: {},
    });
    expect(res.statusCode, res.body).toBe(201);
    expect(res.json().id).toBe(id);
  }
  const nodes = [node("netz", "grid", null), node("pv", "producer", "netz")];
  expect((await api("PUT", "/api/v1/site", { version: 0, nodes })).statusCode).toBe(200);
  const settings = { values: { cloud: true, token: "geheim-token" } };
  expect((await api("PUT", "/api/v1/addons/hello-worker/settings", settings)).statusCode).toBe(200);
  await api("PUT", "/api/v1/control/settings", { reserve: 250, dryRun: false });
  await api("PUT", "/api/v1/settings/system", { timezone: "Europe/Berlin", retention1m: 30 });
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
    expect(backup).toMatchObject({ format: "voltgate-config", version: 1 });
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
      ...{ applied: false, devices: 2, nodes: 2, missingAddons: [], secretsReadable: true },
    });
    expect((await b.api("GET", "/api/v1/site")).json().nodes).toEqual([]);
    const imported = await b.api("POST", "/api/v1/backup/config", backup);
    expect(imported.json()).toMatchObject({ applied: true, restartRequired: true });
    const again = (await b.api("GET", "/api/v1/backup/config")).json<ConfigBackup>();
    expect(withoutCreated(again)).toEqual(withoutCreated(backup));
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
