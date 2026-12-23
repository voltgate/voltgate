import { PLATFORM_API_VERSION } from "@voltgate/sdk/internal";
import { silentLogger } from "../src/logger.js";
import { JournalExport, type JournalSpawn } from "../src/platform/journal.js";
import type { ChildProcess } from "node:child_process";
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { gunzipSync } from "node:zlib";
import { afterEach, describe, expect, it } from "vitest";
import {
  HELLO_DIST,
  setupAdmin,
  startTestCore,
  userSession,
  waitFor,
  zipAddon,
  type TestCore,
} from "./helpers.js";

let core: TestCore;
afterEach(async () => core?.stop());

describe("GET /api/v1/system/health", () => {
  it("liefert Status, Version und API-Version", async () => {
    core = await startTestCore();
    const response = await core.app.inject({ url: "/api/v1/system/health" });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      status: "ok",
      version: expect.any(String),
      api: PLATFORM_API_VERSION,
    });
  });

  it("zählt die Uptime nach der Core-Uhr", async () => {
    core = await startTestCore();
    core.clock.advance(90_000);
    expect((await core.app.inject({ url: "/api/v1/system/health" })).json().uptime).toBe(90);
  });
});

describe("GET /api/v1/system/info", () => {
  it("meldet das offene Setup und danach die Sitzung", async () => {
    core = await startTestCore();
    const before = (await core.app.inject({ url: "/api/v1/system/info" })).json();
    expect(before).toMatchObject({
      setupRequired: true,
      publicRead: true,
      session: { authenticated: false, scope: null },
    });
    const cookie = await setupAdmin(core);
    const after = await core.app.inject({
      url: "/api/v1/system/info",
      cookies: { voltgate_session: cookie },
    });
    expect(after.json()).toMatchObject({
      setupRequired: false,
      session: { authenticated: true, scope: "admin" },
    });
  });

  it("nennt den Benutzer der Sitzung; Token und anonym ohne Benutzer", async () => {
    core = await startTestCore();
    const admin = await setupAdmin(core);
    const jonas = userSession(core);
    const session = async (headers: Record<string, string>) =>
      (await core.app.inject({ url: "/api/v1/system/info", headers })).json().session;
    expect(await session({ cookie: `voltgate_session=${admin}` })).toEqual({
      authenticated: true,
      scope: "admin",
      user: { id: 1, name: "Admin", login: "admin", role: "admin", passwordChange: false },
      switchable: "all",
    });
    expect(await session({ cookie: `voltgate_session=${jonas.cookie}` })).toEqual({
      authenticated: true,
      scope: "read",
      user: {
        id: jonas.id,
        name: "Jonas Keller",
        login: "jonas",
        role: "user",
        passwordChange: false,
      },
      switchable: [],
    });
    const token = await core.app.inject({
      ...{ method: "POST", url: "/api/v1/auth/tokens", payload: { name: "HA", scope: "control" } },
      headers: { cookie: `voltgate_session=${admin}`, origin: "http://localhost" },
    });
    expect(await session({ authorization: `Bearer ${token.json().token}` })).toMatchObject({
      scope: "control",
      user: null,
    });
    expect(await session({})).toMatchObject({ authenticated: false, scope: "read", user: null });
  });

  it("nennt die Zeitzone der Anlage, auch ohne Anmeldung und ohne Lesen", async () => {
    core = await startTestCore();
    await setupAdmin(core);
    core.ctx.system.save({ timezone: "America/New_York" });
    core.ctx.auth.publicRead = false;
    const response = await core.app.inject({ url: "/api/v1/system/info" });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      timezone: "America/New_York",
      session: { authenticated: false, scope: null },
    });
  });

  it("nennt den Hausnamen öffentlich, die Adresse nie; das Log verschweigt die Adresse", async () => {
    core = await startTestCore();
    const cookie = await setupAdmin(core);
    core.ctx.auth.publicRead = false;
    expect((await core.app.inject({ url: "/api/v1/system/info" })).json().houseName).toBeNull();
    const saved = await core.app.inject({
      ...{ method: "PUT", url: "/api/v1/settings/system" },
      ...{ cookies: { voltgate_session: cookie }, headers: { origin: "http://localhost" } },
      payload: { houseName: "Haus am See", address: "Seeweg 7, 79100 Freiburg" },
    });
    expect(saved.statusCode).toBe(200);
    expect(saved.json()).toMatchObject({
      houseName: "Haus am See",
      address: "Seeweg 7, 79100 Freiburg",
    });
    const info = await core.app.inject({ url: "/api/v1/system/info" });
    expect(info.json().houseName).toBe("Haus am See");
    expect(info.body).not.toContain("Seeweg");
    const logged = core.logs.find((line) => line.includes("system settings changed"));
    expect(logged).toContain("addressSet=true");
    expect(core.logs.join("\n")).not.toContain("Seeweg");
  });

  it("Hausname: zu lang → 422, leer löscht", async () => {
    core = await startTestCore();
    core.ctx.system.save({ houseName: "Haus" });
    expect(() => core.ctx.system.save({ houseName: "x".repeat(81) })).toThrow(/houseName/);
    core.ctx.system.save({ houseName: "" });
    expect(core.ctx.system.get().houseName).toBeUndefined();
    const info = await core.app.inject({ url: "/api/v1/system/info" });
    expect(info.json().houseName).toBeNull();
  });
});

describe("GET /api/v1/system/logs", () => {
  it("braucht admin und liefert die letzten Zeilen", async () => {
    core = await startTestCore();
    expect((await core.app.inject({ url: "/api/v1/system/logs" })).statusCode).toBe(401);
    const cookie = await setupAdmin(core);
    core.ctx.logger.info("hello from test");
    const response = await core.app.inject({
      url: "/api/v1/system/logs",
      cookies: { voltgate_session: cookie },
    });
    expect(response.json().lines.at(-1)).toContain('msg="hello from test"');
  });
});

describe("/api/v1/system/log-level", () => {
  const ORIGIN = { origin: "http://localhost" };

  async function admin() {
    core = await startTestCore();
    const cookie = await setupAdmin(core);
    const headers = { cookie: `voltgate_session=${cookie}`, ...ORIGIN };
    const call = (method: "GET" | "PUT" | "POST", url: string, payload?: object) =>
      core.app.inject({ method, url, headers, ...(payload && { payload }) });
    return { call, headers };
  }

  it("liest und setzt den Level als Admin; Logger und Log folgen sofort", async () => {
    const { call } = await admin();
    expect((await call("GET", "/api/v1/system/log-level")).json()).toEqual({
      ...{ level: "info", until: null, duration: null, forced: false, journal: false },
    });
    const put = await call("PUT", "/api/v1/system/log-level", { level: "debug", duration: "24h" });
    expect(put.statusCode, put.body).toBe(200);
    expect(put.json()).toMatchObject({ level: "debug", duration: "24h" });
    expect(core.ctx.logger.isDebug).toBe(true);
    expect(core.logs.join("\n")).toMatch(/msg="log level changed" level=debug until=\S+ by=admin/);
    // debug-Zeilen stehen im Journal (Sink), nicht im Ring der Systemseite
    await call("GET", "/api/v1/system/health");
    expect(core.logs.some((line) => line.includes("level=debug msg=request"))).toBe(true);
    const ringDebug = core.ctx.logRing.lines().filter((line) => /^\S+ level=debug /.test(line));
    expect(ringDebug).toEqual([]);
    const info = await call("PUT", "/api/v1/system/log-level", { level: "info" });
    expect(info.statusCode, info.body).toBe(200);
    expect(core.ctx.logger.isDebug).toBe(false);
  });

  it("prüft Schema (400) und Dauer (422)", async () => {
    const { call } = await admin();
    const unknown = await call("PUT", "/api/v1/system/log-level", { level: "trace" });
    expect([unknown.statusCode, unknown.json().code]).toEqual([400, "validation"]);
    const badDuration = await call("PUT", "/api/v1/system/log-level", {
      ...{ level: "debug", duration: "1y" },
    });
    expect([badDuration.statusCode, badDuration.json().code]).toEqual([400, "validation"]);
    const missing = await call("PUT", "/api/v1/system/log-level", { level: "debug" });
    expect([missing.statusCode, missing.json().code]).toEqual([422, "log-duration-required"]);
  });

  it("verlangt einen Admin: 401 ohne, 403 mit read bzw. control", async () => {
    const { headers } = await admin();
    const token = await core.app.inject({
      ...{ method: "POST", url: "/api/v1/auth/tokens", headers },
      payload: { name: "HA", scope: "control" },
    });
    const jonas = userSession(core);
    const body = { level: "info" };
    const status = async (extra: Record<string, string>, method: "GET" | "PUT") =>
      (
        await core.app.inject({
          ...{ method, url: "/api/v1/system/log-level", headers: { ...ORIGIN, ...extra } },
          ...(method === "PUT" && { payload: body }),
        })
      ).statusCode;
    for (const method of ["GET", "PUT"] as const) {
      expect(await status({}, method)).toBe(401);
      expect(await status({ cookie: `voltgate_session=${jonas.cookie}` }, method)).toBe(403);
      const bearer = { authorization: `Bearer ${token.json().token}` };
      expect(await status(bearer, method)).toBe(403);
    }
  });

  it("Addons übernehmen den Level zur Laufzeit", async () => {
    const { call, headers } = await admin();
    const upload = await core.app.inject({
      ...{ method: "POST", url: "/api/v1/addons" },
      headers: { ...headers, "content-type": "application/zip" },
      payload: Buffer.from(zipAddon(HELLO_DIST)),
    });
    expect(upload.statusCode).toBe(201);
    await call("PUT", "/api/v1/addons/hello-worker/enabled", { enabled: true, confirm: true });
    await waitFor(
      async () =>
        (await call("GET", "/api/v1/addons/hello-worker")).json().status.state === "running",
    );
    const debugLines = () => core.logs.filter((line) => line.includes('msg="hello debug"'));
    expect(
      (await call("POST", "/api/v1/addons/hello-worker/routes/log-debug", {})).statusCode,
    ).toBe(200);
    expect(debugLines()).toEqual([]);
    await call("PUT", "/api/v1/system/log-level", { level: "debug", duration: "7d" });
    await call("POST", "/api/v1/addons/hello-worker/routes/log-debug", {});
    await waitFor(async () => debugLines().length === 1);
    expect(debugLines()[0]).toMatch(/level=debug msg="hello debug" addon=hello-worker part=child/);
    await call("PUT", "/api/v1/system/log-level", { level: "info" });
    await call("POST", "/api/v1/addons/hello-worker/routes/log-debug", {});
    await call("POST", "/api/v1/addons/hello-worker/routes/ping", {});
    expect(debugLines()).toHaveLength(1);
  });
});

describe("GET /api/v1/system/journal", () => {
  const ORIGIN = { origin: "http://localhost" };

  /** journalctl, das eine Zeile ausgibt und mit Code 0 endet */
  const spawn: JournalSpawn = () => {
    const child = Object.assign(new EventEmitter(), {
      ...{ stdout: new PassThrough(), stderr: new PassThrough(), exitCode: null },
      kill: () => true,
    });
    setImmediate(() => {
      child.stdout.end("2026-01-01T00:00:00+0000 pi voltgate[1]: level=info msg=x\n");
      child.stderr.end();
      setImmediate(() => child.emit("close", 0));
    });
    return child as unknown as ChildProcess;
  };

  async function admin(available: boolean) {
    const clock = { now: () => Date.UTC(2026, 11, 23) } as never;
    const journal = new JournalExport({ available, clock, logger: silentLogger(), spawn });
    core = await startTestCore({}, {}, { platform: { journal } });
    const cookie = await setupAdmin(core);
    const headers = { cookie: `voltgate_session=${cookie}`, ...ORIGIN };
    const get = (url: string, extra: Record<string, string> = headers) =>
      core.app.inject({ method: "GET", url, headers: extra });
    return { get, headers };
  }

  it("liefert gzip als Datei des Tages; Status meldet den Download", async () => {
    const { get } = await admin(true);
    const response = await get("/api/v1/system/journal?range=today");
    expect(response.statusCode, response.body).toBe(200);
    expect(response.headers["content-type"]).toBe("application/gzip");
    expect(response.headers["content-disposition"]).toMatch(
      /^attachment; filename="voltgate-journal-\d{4}-\d{2}-\d{2}\.log\.gz"$/,
    );
    expect(gunzipSync(response.rawPayload).toString()).toContain("level=info msg=x");
    expect((await get("/api/v1/system/log-level")).json()).toMatchObject({ journal: true });
  });

  it("ohne systemd 503 journal-unavailable; unbekannter bzw. fehlender Bereich 400", async () => {
    const { get } = await admin(false);
    const unavailable = await get("/api/v1/system/journal?range=24h");
    expect([unavailable.statusCode, unavailable.json().code]).toEqual([503, "journal-unavailable"]);
    expect((await get("/api/v1/system/log-level")).json()).toMatchObject({ journal: false });
    for (const url of ["/api/v1/system/journal?range=1y", "/api/v1/system/journal"]) {
      const invalid = await get(url);
      expect([invalid.statusCode, invalid.json().code]).toEqual([400, "validation"]);
    }
  });

  it("verlangt einen Admin: 401 ohne, 403 mit read bzw. control", async () => {
    const { get, headers } = await admin(true);
    const url = "/api/v1/system/journal?range=today";
    expect((await get(url, ORIGIN)).statusCode).toBe(401);
    const jonas = userSession(core);
    expect((await get(url, { cookie: `voltgate_session=${jonas.cookie}` })).statusCode).toBe(403);
    const token = await core.app.inject({
      ...{ method: "POST", url: "/api/v1/auth/tokens", headers },
      payload: { name: "HA", scope: "control" },
    });
    expect((await get(url, { authorization: `Bearer ${token.json().token}` })).statusCode).toBe(
      403,
    );
  });
});

describe("Fehlerantworten", () => {
  it("antwortet 404 als JSON", async () => {
    core = await startTestCore();
    const response = await core.app.inject({ url: "/api/v1/nope" });
    expect(response.statusCode).toBe(404);
    expect(response.json()).toMatchObject({ code: "not-found" });
  });

  it("antwortet 400 bei ungültigem Body", async () => {
    core = await startTestCore();
    const response = await core.app.inject({
      method: "POST",
      url: "/api/v1/auth/setup",
      payload: { name: "Admin", login: "admin", password: "kurz" },
    });
    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({ code: "validation" });
  });
});
