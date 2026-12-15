import { afterEach, describe, expect, it } from "vitest";
import { sessionCookie, setupAdmin, startTestCore, type TestCore } from "./helpers.js";

let core: TestCore;
afterEach(async () => core?.stop());

const login = (password: string, remoteAddress = "10.0.0.1") =>
  core.app.inject({
    method: "POST",
    url: "/api/v1/auth/login",
    payload: { password },
    remoteAddress,
  });

describe("Setup und Login", () => {
  it("setzt das Passwort nur einmal und meldet mit Cookie an", async () => {
    core = await startTestCore();
    const response = await core.app.inject({
      method: "POST",
      url: "/api/v1/auth/setup",
      payload: { password: "geheim123" },
    });
    const cookie = response.cookies.find((c) => c.name === "voltgate_session");
    expect(cookie).toMatchObject({ httpOnly: true, sameSite: "Strict", path: "/" });
    const again = await core.app.inject({
      method: "POST",
      url: "/api/v1/auth/setup",
      payload: { password: "anders123" },
    });
    expect(again.statusCode).toBe(409);
    expect(again.json().code).toBe("setup-done");
  });

  it("verlangt vor dem Setup kein Login, verweigert es aber", async () => {
    core = await startTestCore();
    expect((await login("egal1234")).json().code).toBe("setup-required");
  });

  it("meldet mit richtigem Passwort an und mit falschem nicht", async () => {
    core = await startTestCore();
    await setupAdmin(core, "geheim123");
    expect((await login("falsch123")).statusCode).toBe(401);
    const ok = await login("geheim123");
    expect(ok.statusCode).toBe(200);
    const info = await core.app.inject({
      url: "/api/v1/system/info",
      cookies: { voltgate_session: sessionCookie(ok) },
    });
    expect(info.json().session).toEqual({ authenticated: true, scope: "admin" });
  });

  it("beendet die Sitzung beim Logout", async () => {
    core = await startTestCore();
    const cookie = await setupAdmin(core);
    await core.app.inject({
      method: "POST",
      url: "/api/v1/auth/logout",
      cookies: { voltgate_session: cookie },
      headers: { origin: "http://localhost:80", host: "localhost:80" },
    });
    const info = await core.app.inject({
      url: "/api/v1/system/info",
      cookies: { voltgate_session: cookie },
    });
    expect(info.json().session.authenticated).toBe(false);
  });

  // 31 Tage Zeitsprung lösen viele Timer aus (allein ~2,5 s), unter Volllast mehr als 5 s
  it("läuft die Sitzung nach 30 Tagen ohne Nutzung ab", async () => {
    core = await startTestCore();
    const cookie = await setupAdmin(core);
    core.clock.advance(31 * 24 * 3600_000);
    const info = await core.app.inject({
      url: "/api/v1/system/info",
      cookies: { voltgate_session: cookie },
    });
    expect(info.json().session.authenticated).toBe(false);
  }, 20_000);
});

describe("Login-Sperre", () => {
  it("sperrt nach 5 Fehlversuchen 60 s und verdoppelt danach", async () => {
    core = await startTestCore();
    await setupAdmin(core, "geheim123");
    for (let i = 0; i < 5; i++) expect((await login("falsch123")).statusCode).toBe(401);
    const locked = await login("geheim123");
    expect(locked.statusCode).toBe(429);
    expect(locked.json().details.retryAfter).toBe(60);
    core.clock.advance(60_000);
    expect((await login("falsch123")).statusCode).toBe(401);
    expect((await login("geheim123")).json().details.retryAfter).toBe(120);
    core.clock.advance(120_000);
    expect((await login("geheim123")).statusCode).toBe(200);
  });

  it("begrenzt die Sperre auf 15 min und gilt pro Client", async () => {
    core = await startTestCore();
    await setupAdmin(core, "geheim123");
    for (let i = 0; i < 5; i++) await login("falsch123");
    for (let i = 0; i < 6; i++) {
      core.clock.advance(15 * 60_000);
      await login("falsch123");
    }
    expect((await login("geheim123")).json().details.retryAfter).toBe(900);
    expect((await login("geheim123", "10.0.0.2")).statusCode).toBe(200);
  });
});

describe("Origin-Prüfung", () => {
  const changeSettings = (headers: Record<string, string>, cookie?: string) =>
    core.app.inject({
      method: "PUT",
      url: "/api/v1/settings/security",
      payload: { publicRead: false },
      headers: { host: "voltgate.local", ...headers },
      cookies: cookie ? { voltgate_session: cookie } : {},
    });

  it("lehnt eine fremde Origin mit Cookie ab (403)", async () => {
    core = await startTestCore();
    const cookie = await setupAdmin(core);
    const response = await changeSettings({ origin: "http://evil.example" }, cookie);
    expect(response.statusCode).toBe(403);
    expect(response.json().code).toBe("origin-mismatch");
    expect((await changeSettings({}, cookie)).statusCode).toBe(403);
  });

  it("erlaubt passende Origin oder Referer", async () => {
    core = await startTestCore();
    const cookie = await setupAdmin(core);
    expect((await changeSettings({ origin: "http://voltgate.local" }, cookie)).statusCode).toBe(
      200,
    );
    expect(
      (await changeSettings({ referer: "http://voltgate.local/#/settings" }, cookie)).statusCode,
    ).toBe(200);
  });

  it("nimmt Bearer-Anfragen aus", async () => {
    core = await startTestCore();
    const cookie = await setupAdmin(core);
    const token = await createToken(cookie, "admin");
    const response = await changeSettings({
      authorization: `Bearer ${token}`,
      origin: "http://evil.example",
    });
    expect(response.statusCode).toBe(200);
  });
});

async function createToken(cookie: string, scope: string): Promise<string> {
  const response = await core.app.inject({
    method: "POST",
    url: "/api/v1/auth/tokens",
    payload: { name: "Home Assistant", scope },
    cookies: { voltgate_session: cookie },
    headers: { host: "voltgate.local", origin: "http://voltgate.local" },
  });
  expect(response.statusCode).toBe(201);
  return response.json().token;
}

describe("API-Tokens", () => {
  it("legt Tokens an, prüft den Scope und widerruft sie", async () => {
    core = await startTestCore();
    const cookie = await setupAdmin(core);
    const token = await createToken(cookie, "read");
    expect(token).toMatch(/^voltgate_/);
    const bearer = { authorization: `Bearer ${token}` };
    const info = await core.app.inject({ url: "/api/v1/system/info", headers: bearer });
    expect(info.json().session).toEqual({ authenticated: true, scope: "read" });
    expect(
      (await core.app.inject({ url: "/api/v1/auth/tokens", headers: bearer })).statusCode,
    ).toBe(403);
    const list = await core.app.inject({
      url: "/api/v1/auth/tokens",
      cookies: { voltgate_session: cookie },
    });
    const [entry] = list.json().tokens;
    expect(entry).toMatchObject({
      name: "Home Assistant",
      scope: "read",
      lastUsed: expect.any(Number),
    });
    expect(JSON.stringify(list.json())).not.toContain(token);
    const del = await core.app.inject({
      method: "DELETE",
      url: `/api/v1/auth/tokens/${entry.id}`,
      headers: { authorization: `Bearer ${await createToken(cookie, "admin")}` },
    });
    expect(del.statusCode).toBe(200);
    expect(
      (await core.app.inject({ url: "/api/v1/system/info", headers: bearer })).json().session
        .authenticated,
    ).toBe(false);
  });

  it("speichert nur den Hash", async () => {
    core = await startTestCore();
    const token = await createToken(await setupAdmin(core), "control");
    const rows = core.ctx.db.prepare("SELECT hash FROM api_tokens").all();
    expect(rows[0].hash).not.toBe(token);
    expect(String(rows[0].hash)).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe("Passwort ändern und publicRead", () => {
  it("ändert das Passwort und beendet alte Sitzungen", async () => {
    core = await startTestCore();
    const cookie = await setupAdmin(core, "geheim123");
    const other = sessionCookie(await login("geheim123"));
    const response = await core.app.inject({
      method: "PUT",
      url: "/api/v1/auth/password",
      payload: { current: "geheim123", password: "neuespasswort" },
      cookies: { voltgate_session: cookie },
      headers: { host: "voltgate.local", origin: "http://voltgate.local" },
    });
    expect(response.statusCode).toBe(200);
    const info = await core.app.inject({
      url: "/api/v1/system/info",
      cookies: { voltgate_session: other },
    });
    expect(info.json().session.authenticated).toBe(false);
    expect((await login("neuespasswort")).statusCode).toBe(200);
  });

  it("gibt ohne Login nur bei publicRead die Stufe read", async () => {
    core = await startTestCore();
    const cookie = await setupAdmin(core);
    expect((await core.app.inject({ url: "/api/v1/system/info" })).json().session.scope).toBe(
      "read",
    );
    core.ctx.auth.publicRead = false;
    expect((await core.app.inject({ url: "/api/v1/system/info" })).json().session.scope).toBe(null);
    const settings = await core.app.inject({
      url: "/api/v1/settings/security",
      cookies: { voltgate_session: cookie },
    });
    expect(settings.json()).toEqual({ publicRead: false });
  });

  it("setzt den Admin per reset zurück", async () => {
    core = await startTestCore();
    await setupAdmin(core);
    core.ctx.auth.resetAdmin();
    expect((await core.app.inject({ url: "/api/v1/system/info" })).json().setupRequired).toBe(true);
  });
});
