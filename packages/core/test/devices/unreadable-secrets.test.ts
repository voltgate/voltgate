// Verbindungen mit Secrets, die sich nicht entschlüsseln lassen (verlorener `secret.key`, Backup einer
// anderen Installation): Der Core startet, neue Zugangsdaten beheben den Fehler
import type { AddonManifest, ConfigBackup, DeviceInfo } from "@voltgate/sdk/schema";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  HELLO_DIST,
  sessionCookie,
  setupAdmin,
  startTestCore,
  waitFor,
  zipAddon,
  type TestCore,
} from "../helpers.js";

const cores: TestCore[] = [];

afterEach(async () => {
  for (const c of cores.splice(0)) await c.stop();
});

const ORIGIN = { origin: "http://localhost:80", host: "localhost:80" };
const PASSWORD = "geheim123";
const SECRET = "altes-geraete-passwort";
const NEW_SECRET = "neues-geraete-passwort";

type Method = "GET" | "POST" | "PUT";

/** `hello-switch` mit Pflichtfeld `pw` als Secret, `hello-plug` ohne */
function addonWithSecret(): Buffer {
  const { devices = [] } = JSON.parse(
    readFileSync(join(HELLO_DIST, "voltgate-addon.json"), "utf8"),
  ) as AddonManifest;
  const pw = {
    ...{ type: "secret", key: "pw", required: true },
    label: "hello-worker.field.token",
  };
  const withSecret = devices.map((def) =>
    def.type === "hello-switch"
      ? { ...def, config: { ...def.config, fields: [...(def.config?.fields ?? []), pw] } }
      : def,
  );
  // Ohne Berechtigungen, sonst wartet das Aktivieren auf eine Bestätigung
  return Buffer.from(zipAddon(HELLO_DIST, { devices: withSecret, permissions: {} }));
}

const newDataDir = () => mkdtempSync(join(tmpdir(), "voltgate-secrets-"));

/** Core auf Dateien in `dataDir`; nach dem ersten Start mit Anmeldung statt Einrichtung */
async function coreOn(dataDir: string, first: boolean) {
  const c = await startTestCore({}, {}, { dataDir });
  cores.push(c);
  const login = async () => {
    const res = await c.app.inject({
      ...{ method: "POST", url: "/api/v1/auth/login", headers: ORIGIN },
      payload: { login: "admin", password: PASSWORD },
    });
    return sessionCookie(res);
  };
  const cookie = first ? await setupAdmin(c, PASSWORD) : await login();
  const headers = { ...ORIGIN, cookie: `voltgate_session=${cookie}` };
  const api = (method: Method, url: string, payload?: object) =>
    c.app.inject({ method, url, headers, ...(payload ? { payload } : {}) });
  const install = () =>
    c.app.inject({
      ...{ method: "POST", url: "/api/v1/addons", payload: addonWithSecret() },
      headers: { ...headers, "content-type": "application/zip" },
    });
  const status = async (id: string) =>
    (await api("GET", `/api/v1/devices/${id}`)).json<{ device: DeviceInfo }>().device.status;
  return { core: c, api, install, status };
}

type Ctx = Awaited<ReturnType<typeof coreOn>>;

/** Erst die Verbindung mit Secret, dann die ohne: Der Fehler der ersten hält die zweite nicht auf */
async function addDevices({ api }: Ctx): Promise<void> {
  const connections = [
    { type: "hello-switch", name: "Alpha", config: { pw: SECRET } },
    { type: "hello-plug", name: "Beta", config: {} },
  ];
  for (const connection of connections) {
    const device = { addon: "hello-worker", ...connection };
    const assets = [{ function: "consumer", name: connection.name }];
    const res = await api("POST", "/api/v1/assets", { device, assets });
    expect(res.statusCode, res.body).toBe(201);
  }
}

async function installed(dataDir: string): Promise<Ctx> {
  const ctx = await coreOn(dataDir, true);
  expect((await ctx.install()).statusCode).toBe(201);
  return ctx;
}

async function stop({ core }: Ctx): Promise<void> {
  cores.splice(cores.indexOf(core), 1);
  await core.stop();
}

/** Anlage mit beiden Verbindungen, danach Neustart ohne den alten `secret.key` */
async function restartedWithoutKey(): Promise<Ctx> {
  const dataDir = newDataDir();
  const before = await installed(dataDir);
  await addDevices(before);
  await stop(before);
  rmSync(join(dataDir, "secret.key"));
  return coreOn(dataDir, false);
}

/** Versiegelter Wert, wie er in der Datenbank steht */
function sealedOf({ core }: Ctx): string {
  const row = core.ctx.db.prepare("SELECT config FROM devices WHERE id = 'alpha'").get();
  return (JSON.parse(String(row?.config)) as { pw: string }).pw;
}

describe("nicht lesbare Secrets einer Verbindung", () => {
  it("Core startet: betroffene Verbindung mit Fehler, die übrigen konfiguriert", async () => {
    const ctx = await restartedWithoutKey();
    await waitFor(async () => (await ctx.status("alpha")).state === "error");
    expect((await ctx.status("alpha")).message).toMatch(/^Secret pw not readable/);
    await waitFor(async () => {
      const res = await ctx.api("GET", "/api/v1/addons/hello-worker/routes/plug/beta");
      return res.json().provides !== null;
    });
    expect((await ctx.status("beta")).state).toBe("ok");
  });

  it("neues Secret: Test und Speichern gelingen, der Status wechselt auf ok", async () => {
    const ctx = await restartedWithoutKey();
    await waitFor(async () => (await ctx.status("alpha")).state === "error");
    const unchanged = await ctx.api("PUT", "/api/v1/devices/alpha", {
      config: { pw: { set: true } },
    });
    expect(unchanged.statusCode).toBe(422);
    expect(unchanged.json()).toMatchObject({
      code: "settings-invalid",
      details: { fields: { pw: { code: "required" } } },
    });
    const config = { pw: NEW_SECRET };
    const tested = await ctx.api("POST", "/api/v1/devices/test", {
      ...{ addon: "hello-worker", type: "hello-switch", device: "alpha", config },
    });
    expect(tested.json(), tested.body).toMatchObject({ ok: true });
    const saved = await ctx.api("PUT", "/api/v1/devices/alpha", { config });
    expect(saved.statusCode, saved.body).toBe(200);
    expect(saved.json<DeviceInfo>().status).toEqual({ state: "ok", message: null });
  });

  it("Backup einer anderen Installation: Core startet nach dem Import", async () => {
    const source = await installed(newDataDir());
    await addDevices(source);
    const backup = (await source.api("GET", "/api/v1/backup/config")).json<ConfigBackup>();
    const dataDir = newDataDir();
    const target = await installed(dataDir);
    const imported = await target.api("POST", "/api/v1/backup/config", backup);
    expect(imported.json(), imported.body).toMatchObject({ applied: true, secretsReadable: false });
    await stop(target);
    const ctx = await coreOn(dataDir, false);
    await waitFor(async () => (await ctx.status("alpha")).state === "error");
    expect((await ctx.status("beta")).state).toBe("ok");
  });

  it("weder Log noch Antworten nennen das Secret oder den versiegelten Wert", async () => {
    const ctx = await restartedWithoutKey();
    await waitFor(async () => (await ctx.status("alpha")).state === "error");
    const secrets = [SECRET, sealedOf(ctx), NEW_SECRET];
    const config = { pw: NEW_SECRET };
    const answers = [
      await ctx.api("GET", "/api/v1/devices/alpha"),
      await ctx.api("GET", "/api/v1/devices/alpha/config"),
      await ctx.api("PUT", "/api/v1/devices/alpha", { config: { pw: { set: true } } }),
      await ctx.api("PUT", "/api/v1/devices/alpha", { config }),
    ].map((response) => response.body);
    secrets.push(sealedOf(ctx));
    expect(ctx.core.logs.join("\n")).toMatch(/device configure failed.*device=alpha/);
    for (const text of [...ctx.core.logs, ...answers])
      for (const secret of secrets) expect(text).not.toContain(secret);
  });
});
