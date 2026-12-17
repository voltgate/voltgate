import { PLATFORM_API_VERSION } from "@voltgate/sdk/internal";
import { afterEach, describe, expect, it } from "vitest";
import { setupAdmin, startTestCore, type TestCore } from "./helpers.js";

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
      payload: { password: "kurz" },
    });
    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({ code: "validation" });
  });
});
