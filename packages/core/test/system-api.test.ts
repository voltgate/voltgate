import { PLATFORM_API_VERSION } from "@voltgate/sdk/internal";
import { afterEach, describe, expect, it } from "vitest";
import { setupAdmin, startTestCore, userSession, type TestCore } from "./helpers.js";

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
