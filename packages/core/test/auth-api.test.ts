import { afterEach, describe, expect, it } from "vitest";
import WebSocket from "ws";
import { DEFAULT_LIMITS } from "../src/addons/package.js";
import {
  HELLO_DIST,
  sessionCookie,
  setupAdmin,
  startTestCore,
  userSession,
  waitFor,
  zipAddon,
  type TestCore,
} from "./helpers.js";

let core: TestCore;
const sockets: WebSocket[] = [];
afterEach(async () => {
  sockets.forEach((s) => s.terminate());
  sockets.length = 0;
  await core?.stop();
});

const ORIGIN = { host: "voltgate.local", origin: "http://voltgate.local" };

const login = (name: string, password: string, remoteAddress = "10.0.0.1") =>
  core.app.inject({
    method: "POST",
    url: "/api/v1/auth/login",
    payload: { login: name, password },
    remoteAddress,
  });

const info = (cookie?: string) =>
  core.app.inject({
    url: "/api/v1/system/info",
    cookies: cookie ? { voltgate_session: cookie } : {},
  });

const changePassword = (cookie: string, payload: Record<string, string>) =>
  core.app.inject({
    method: "PUT",
    url: "/api/v1/auth/password",
    payload,
    cookies: { voltgate_session: cookie },
    headers: ORIGIN,
  });

describe("Setup und Login", () => {
  it("legt den ersten Admin nur einmal an und meldet mit Cookie an", async () => {
    core = await startTestCore();
    const response = await core.app.inject({
      method: "POST",
      url: "/api/v1/auth/setup",
      payload: { name: "Mara Keller", login: "Mara", password: "geheim123" },
    });
    const cookie = response.cookies.find((c) => c.name === "voltgate_session");
    expect(cookie).toMatchObject({ httpOnly: true, sameSite: "Strict", path: "/" });
    expect((await info(cookie?.value)).json().session).toEqual({
      authenticated: true,
      scope: "admin",
      user: { id: 1, name: "Mara Keller", login: "mara", role: "admin", passwordChange: false },
      switchable: "all",
    });
    const again = await core.app.inject({
      method: "POST",
      url: "/api/v1/auth/setup",
      payload: { name: "Andere", login: "andere", password: "anders123" },
    });
    expect(again.statusCode).toBe(409);
    expect(again.json().code).toBe("setup-done");
    expect(core.logs.join("\n")).toContain('msg="admin created" login=mara');
  });

  it("weist ungültige Anmeldenamen beim Setup ab (400)", async () => {
    core = await startTestCore();
    const response = await core.app.inject({
      method: "POST",
      url: "/api/v1/auth/setup",
      payload: { name: "Admin", login: "ad min", password: "geheim123" },
    });
    expect(response.statusCode).toBe(400);
  });

  it("verlangt vor dem Setup kein Login, verweigert es aber", async () => {
    core = await startTestCore();
    expect((await login("admin", "egal1234")).json().code).toBe("setup-required");
  });

  it("falscher Name und falsches Passwort ergeben dieselbe Antwort; Groß-/Kleinschreibung egal", async () => {
    core = await startTestCore();
    await setupAdmin(core, "geheim123");
    const wrongPassword = await login("admin", "falsch123");
    const wrongName = await login("niemand", "geheim123");
    expect(wrongPassword.statusCode).toBe(401);
    expect(wrongName.statusCode).toBe(401);
    expect(wrongName.json()).toEqual(wrongPassword.json());
    const ok = await login("Admin", "geheim123");
    expect(ok.statusCode).toBe(200);
    expect((await info(sessionCookie(ok))).json().session).toMatchObject({
      authenticated: true,
      scope: "admin",
      user: { login: "admin", role: "admin" },
    });
    const logs = core.logs.join("\n");
    expect(logs).toContain('msg="login failed" login=admin');
    expect(logs).toContain('msg="login failed" login=?');
    expect(logs).not.toContain("niemand");
    expect(logs).not.toContain("geheim123");
  });

  it("setzt last_login beim Login", async () => {
    core = await startTestCore();
    await setupAdmin(core, "geheim123");
    expect(core.ctx.auth.users.get(1)?.lastLogin).toBeNull();
    core.clock.advance(5_000);
    await login("admin", "geheim123");
    expect(core.ctx.auth.users.get(1)?.lastLogin).toBe(core.clock.now());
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
    expect((await info(cookie)).json().session.authenticated).toBe(false);
  });

  // 31 Tage Zeitsprung lösen viele Timer aus (allein ~2,5 s), unter Volllast mehr als 5 s
  it("läuft die Sitzung nach 30 Tagen ohne Nutzung ab", async () => {
    core = await startTestCore();
    const cookie = await setupAdmin(core);
    core.clock.advance(31 * 24 * 3600_000);
    expect((await info(cookie)).json().session.authenticated).toBe(false);
  }, 20_000);
});

describe("Login-Sperre", () => {
  it("sperrt nach 5 Fehlversuchen 60 s und verdoppelt danach", async () => {
    core = await startTestCore();
    await setupAdmin(core, "geheim123");
    for (let i = 0; i < 5; i++) expect((await login("admin", "falsch123")).statusCode).toBe(401);
    const locked = await login("admin", "geheim123");
    expect(locked.statusCode).toBe(429);
    expect(locked.json().details.retryAfter).toBe(60);
    core.clock.advance(60_000);
    expect((await login("admin", "falsch123")).statusCode).toBe(401);
    expect((await login("admin", "geheim123")).json().details.retryAfter).toBe(120);
    core.clock.advance(120_000);
    expect((await login("admin", "geheim123")).statusCode).toBe(200);
  });

  it("30 parallele Logins mit falschem Passwort: höchstens 5 Prüfungen, danach gesperrt", async () => {
    core = await startTestCore();
    await setupAdmin(core, "geheim123");
    const responses = await Promise.all(
      Array.from({ length: 30 }, () => login("admin", "falsch123")),
    );
    const codes = responses.map((response) => response.statusCode);
    expect(codes.filter((code) => code === 401)).toHaveLength(5);
    expect(codes.filter((code) => code === 429)).toHaveLength(25);
    const locked = await login("admin", "geheim123");
    expect(locked.statusCode).toBe(429);
    expect(locked.json().details.retryAfter).toBe(60);
  });

  it("5 parallele Logins mit richtigem Passwort gehen alle durch", async () => {
    core = await startTestCore();
    await setupAdmin(core, "geheim123");
    const responses = await Promise.all(
      Array.from({ length: 5 }, () => login("admin", "geheim123")),
    );
    expect(responses.map((response) => response.statusCode)).toEqual([200, 200, 200, 200, 200]);
    expect(core.ctx.auth.limiter.pending).toBe(0);
  });

  it("begrenzt die Sperre auf 15 min und gilt pro Client", async () => {
    core = await startTestCore();
    await setupAdmin(core, "geheim123");
    for (let i = 0; i < 5; i++) await login("niemand", "falsch123");
    for (let i = 0; i < 6; i++) {
      core.clock.advance(15 * 60_000);
      await login("niemand", "falsch123");
    }
    expect((await login("admin", "geheim123")).json().details.retryAfter).toBe(900);
    expect((await login("admin", "geheim123", "10.0.0.2")).statusCode).toBe(200);
  });

  it("sperrt einen Anmeldenamen nach 20 Fehlern über mehrere Clients, unbekannte Namen gleich", async () => {
    core = await startTestCore();
    await setupAdmin(core, "geheim123");
    for (const name of ["admin", "niemand"]) {
      for (let i = 0; i < 20; i++) {
        expect((await login(name, "falsch123", `10.0.1.${i}`)).statusCode).toBe(401);
      }
      const locked = await login(name, "geheim123", "10.0.2.1");
      expect(locked.statusCode).toBe(429);
      expect(locked.json().details.retryAfter).toBe(60);
    }
    expect((await login("ADMIN", "geheim123", "10.0.2.2")).statusCode).toBe(429);
    core.clock.advance(60_000);
    expect((await login("admin", "geheim123", "10.0.2.3")).statusCode).toBe(200);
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
    headers: ORIGIN,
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
    const tokenInfo = await core.app.inject({ url: "/api/v1/system/info", headers: bearer });
    expect(tokenInfo.json().session).toEqual({
      ...{ authenticated: true, scope: "read", user: null, switchable: [] },
    });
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
      createdBy: { id: 1, name: "Admin" },
    });
    expect(JSON.stringify(list.json())).not.toContain(token);
    const adminBearer = { authorization: `Bearer ${await createToken(cookie, "admin")}` };
    const revoke = () =>
      core!.app.inject({
        method: "DELETE",
        url: `/api/v1/auth/tokens/${entry.id}`,
        headers: adminBearer,
      });
    expect((await revoke()).statusCode).toBe(200);
    expect(core.logs.join("\n")).toMatch(/api token revoked.*id=1 by=token:2/);
    const again = await revoke();
    expect(again.statusCode).toBe(404);
    expect(again.json().code).toBe("not-found");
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
    expect(core.logs.join("\n")).not.toContain(token);
  });

  it("überlebt das Löschen des Admins, der es angelegt hat", async () => {
    core = await startTestCore();
    await setupAdmin(core);
    const mara = userSession(core, { role: "admin", login: "mara", name: "Mara" });
    const token = await createToken(mara.cookie, "control");
    core.ctx.auth.accounts.remove(mara.id, { userId: 1, by: "admin" });
    const response = await core.app.inject({
      url: "/api/v1/system/info",
      headers: { authorization: `Bearer ${token}` },
    });
    expect(response.json().session).toMatchObject({ authenticated: true, scope: "control" });
    expect(core.ctx.auth.tokens.list()[0].createdBy).toBeNull();
  });
});

describe("Passwort ändern", () => {
  it("ändert das Passwort mit dem bisherigen und beendet nur die anderen Sitzungen des Benutzers", async () => {
    core = await startTestCore();
    const cookie = await setupAdmin(core, "geheim123");
    const other = sessionCookie(await login("admin", "geheim123"));
    const jonas = userSession(core);
    const wrong = await changePassword(cookie, { current: "falsch123", password: "neuespasswort" });
    expect(wrong.statusCode).toBe(403);
    expect(wrong.json().code).toBe("invalid-credentials");
    expect((await changePassword(cookie, { password: "neuespasswort" })).statusCode).toBe(403);
    const response = await changePassword(cookie, {
      current: "geheim123",
      password: "neuespasswort",
    });
    expect(response.statusCode).toBe(200);
    expect((await info(sessionCookie(response))).json().session.authenticated).toBe(true);
    expect((await info(other)).json().session.authenticated).toBe(false);
    expect((await info(cookie)).json().session.authenticated).toBe(false);
    expect((await info(jonas.cookie)).json().session.authenticated).toBe(true);
    expect((await login("admin", "neuespasswort")).statusCode).toBe(200);
  });

  it("30 parallele Wechsel mit falschem bisherigem Passwort: höchstens 5 Prüfungen", async () => {
    core = await startTestCore();
    const cookie = await setupAdmin(core, "geheim123");
    const wrong = { current: "falsch123", password: "neuespasswort" };
    const responses = await Promise.all(
      Array.from({ length: 30 }, () => changePassword(cookie, wrong)),
    );
    const invalid = responses.filter((response) => response.statusCode === 403);
    expect(invalid.map((response) => response.json().code)).toEqual(
      Array.from({ length: 5 }, () => "invalid-credentials"),
    );
    expect(responses.filter((response) => response.statusCode === 429)).toHaveLength(25);
  });

  it("braucht eine Sitzung (anonym und Token → 401)", async () => {
    core = await startTestCore();
    const cookie = await setupAdmin(core);
    const token = await createToken(cookie, "admin");
    const anonymous = await core.app.inject({
      method: "PUT",
      url: "/api/v1/auth/password",
      payload: { current: "geheim123", password: "neuespasswort" },
    });
    expect(anonymous.statusCode).toBe(401);
    const bearer = await core.app.inject({
      method: "PUT",
      url: "/api/v1/auth/password",
      payload: { current: "geheim123", password: "neuespasswort" },
      headers: { authorization: `Bearer ${token}` },
    });
    expect(bearer.statusCode).toBe(401);
  });

  it("nach einem Startpasswort: nur lesen, Wechsel ohne `current`", async () => {
    core = await startTestCore();
    await setupAdmin(core);
    const jonas = userSession(core, { role: "admin", passwordChange: true });
    expect((await info(jonas.cookie)).json().session).toMatchObject({
      scope: "read",
      user: { role: "admin", passwordChange: true },
    });
    const write = await core.app.inject({
      method: "PUT",
      url: "/api/v1/settings/security",
      payload: { publicRead: false },
      cookies: { voltgate_session: jonas.cookie },
      headers: ORIGIN,
    });
    expect(write.statusCode).toBe(403);
    expect(write.json().code).toBe("password-change-required");
    const changed = await changePassword(jonas.cookie, { password: "meinpasswort" });
    expect(changed.statusCode).toBe(200);
    expect((await info(sessionCookie(changed))).json().session).toMatchObject({
      scope: "admin",
      user: { passwordChange: false },
    });
  });
});

describe("Sperre nach einem Startpasswort", () => {
  it("lehnt schreibende Anfragen ab, auch Addon-Routen mit `read`; GET, Passwort und Logout gehen", async () => {
    core = await startTestCore();
    const admin = await setupAdmin(core);
    const headers = { cookie: `voltgate_session=${admin}`, ...ORIGIN };
    const upload = await core.app.inject({
      method: "POST",
      url: "/api/v1/addons",
      headers: { ...headers, "content-type": "application/zip" },
      payload: Buffer.from(zipAddon(HELLO_DIST)),
    });
    expect(upload.statusCode).toBe(201);
    await core.app.inject({
      method: "PUT",
      url: "/api/v1/addons/hello-worker/enabled",
      headers,
      payload: { enabled: true, confirm: true },
    });
    await waitFor(async () => {
      const response = await core.app.inject({ url: "/api/v1/addons/hello-worker" });
      return response.json().status.state === "running";
    });
    const jonas = userSession(core, { passwordChange: true });
    const as = (method: "GET" | "POST" | "PUT", url: string, payload?: object) =>
      core.app.inject({
        ...{ method, url, headers: ORIGIN, cookies: { voltgate_session: jonas.cookie } },
        ...(payload && { payload }),
      });
    const ping = await as("POST", "/api/v1/addons/hello-worker/routes/ping", {});
    expect(ping.statusCode).toBe(403);
    expect(ping.json().code).toBe("password-change-required");
    const mode = await as("PUT", "/api/v1/consumers/wallbox/mode", { mode: "on" });
    expect(mode.json().code).toBe("password-change-required");
    // Auch an Addon-Routen kommt die Stufe vor dem Lesen des Bodys
    const broken = (cookies: Record<string, string>) =>
      core.app.inject({
        ...{ method: "POST", url: "/api/v1/addons/hello-worker/routes/counter", cookies },
        headers: { ...ORIGIN, "content-type": "application/json" },
        payload: "{kaputt",
      });
    expect((await broken({})).statusCode).toBe(401);
    expect((await broken({ voltgate_session: admin })).statusCode).toBe(400);
    expect((await as("GET", "/api/v1/addons/hello-worker/routes/greeting")).statusCode).toBe(200);
    expect((await as("GET", "/api/v1/assets")).statusCode).toBe(200);
    expect((await as("POST", "/api/v1/auth/logout")).statusCode).toBe(200);
    expect((await info(jonas.cookie)).json().session.authenticated).toBe(false);
  });
});

describe("Stufe vor dem Lesen des Bodys", () => {
  it("zu großes ZIP: ohne Anmeldung 401, erst für den Admin prüft der Parser die Größe", async () => {
    core = await startTestCore();
    const admin = await setupAdmin(core);
    const upload = (cookies: Record<string, string>) =>
      core.app.inject({
        ...{ method: "POST", url: "/api/v1/addons", cookies },
        headers: { ...ORIGIN, "content-type": "application/zip" },
        payload: Buffer.alloc(DEFAULT_LIMITS.maxBytes + 1),
      });
    expect((await upload({})).statusCode).toBe(401);
    expect((await upload({ voltgate_session: admin })).statusCode).toBe(413);
  });
});

describe("WebSocket beendeter Sitzungen", () => {
  let address: string | undefined;
  async function connect(cookie: string) {
    address ??= await core.app.listen({ host: "127.0.0.1", port: 0 });
    const socket = new WebSocket(`${address.replace("http", "ws")}/api/v1/ws`, {
      headers: { cookie: `voltgate_session=${cookie}`, origin: address },
    });
    sockets.push(socket);
    const closed: { code?: number } = {};
    socket.on("close", (code) => (closed.code = code));
    socket.on("error", () => undefined);
    await new Promise((resolve) => socket.on("open", resolve));
    return closed;
  }

  it("schließt den Socket der Sitzung mit 4401, andere bleiben offen", async () => {
    core = await startTestCore();
    address = undefined;
    const admin = await setupAdmin(core);
    const jonas = userSession(core);
    const jonasSocket = await connect(jonas.cookie);
    const adminSocket = await connect(admin);
    await core.ctx.auth.accounts.resetPassword(jonas.id, { userId: 1, by: "admin" });
    await waitFor(() => jonasSocket.code !== undefined);
    expect(jonasSocket.code).toBe(4401);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(adminSocket.code).toBeUndefined();
  });

  it("schließt die Sockets eines herabgestuften Admins mit 4401", async () => {
    core = await startTestCore();
    address = undefined;
    const admin = await setupAdmin(core);
    const mara = userSession(core, { role: "admin", login: "mara" });
    const maraSocket = await connect(mara.cookie);
    const adminSocket = await connect(admin);
    core.ctx.auth.accounts.update(mara.id, { name: "Mara" }, { userId: 1, by: "admin" });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(maraSocket.code).toBeUndefined();
    core.ctx.auth.accounts.update(mara.id, { role: "user" }, { userId: 1, by: "admin" });
    await waitFor(() => maraSocket.code !== undefined);
    expect(maraSocket.code).toBe(4401);
    expect(adminSocket.code).toBeUndefined();
  });
});

describe("publicRead und reset-password", () => {
  it("gibt ohne Login nur bei publicRead die Stufe read", async () => {
    core = await startTestCore();
    const cookie = await setupAdmin(core);
    expect((await info()).json().session).toEqual({
      authenticated: false,
      scope: "read",
      user: null,
      switchable: [],
    });
    core.ctx.auth.publicRead = false;
    expect((await info()).json().session.scope).toBe(null);
    const settings = await core.app.inject({
      url: "/api/v1/settings/security",
      cookies: { voltgate_session: cookie },
    });
    expect(settings.json()).toEqual({ publicRead: false, allowedHosts: [], configHosts: [] });
  });

  it("setzt ein Startpasswort für den ältesten Admin bzw. einen Namen und beendet dessen Sitzungen", async () => {
    core = await startTestCore();
    expect(await core.ctx.auth.resetPassword()).toBeNull();
    const cookie = await setupAdmin(core);
    const jonas = userSession(core);
    const reset = await core.ctx.auth.resetPassword();
    expect(reset).toEqual({ login: "admin", password: expect.stringMatching(/^[a-z-]+-\d{4}$/) });
    expect((await info(cookie)).json().session.authenticated).toBe(false);
    expect((await info(jonas.cookie)).json().session.authenticated).toBe(true);
    const ok = await login("admin", reset?.password ?? "");
    expect((await info(sessionCookie(ok))).json().session.user.passwordChange).toBe(true);
    expect((await core.ctx.auth.resetPassword("JONAS"))?.login).toBe("jonas");
    await expect(core.ctx.auth.resetPassword("niemand")).rejects.toMatchObject({
      code: "user-not-found",
    });
    expect(core.logs.join("\n")).not.toContain(reset?.password ?? "-");
  });
});

describe("Sitzungen unter /api/v1/auth/sessions", () => {
  const MAC_SAFARI =
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15";
  const IPHONE =
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1";

  const as = (cookie: string, method: "GET" | "DELETE", url: string) =>
    core.app.inject({ method, url, cookies: { voltgate_session: cookie }, headers: ORIGIN });

  /** Admin am Mac (Setup) und am Telefon (Login) */
  async function twoSessions() {
    core = await startTestCore();
    const setup = await core.app.inject({
      ...{ method: "POST", url: "/api/v1/auth/setup" },
      payload: { name: "Admin", login: "admin", password: "geheim123" },
      headers: { "user-agent": MAC_SAFARI },
    });
    const mac = sessionCookie(setup);
    core.clock.advance(60_000);
    const phone = sessionCookie(
      await core.app.inject({
        ...{ method: "POST", url: "/api/v1/auth/login" },
        payload: { login: "admin", password: "geheim123" },
        headers: { "user-agent": IPHONE },
      }),
    );
    return { mac, phone };
  }

  const list = async (cookie: string) =>
    (await as(cookie, "GET", "/api/v1/auth/sessions")).json<{
      sessions: {
        id: string;
        device: string;
        browser: string;
        current: boolean;
        lastSeen: number;
      }[];
    }>().sessions;

  it("listet nur eigene Sitzungen mit Gerät, Browser und `current`, zuletzt aktive zuerst", async () => {
    const { mac, phone } = await twoSessions();
    userSession(core);
    const sessions = await list(mac);
    expect(sessions.map(({ device, browser, current }) => ({ device, browser, current }))).toEqual([
      { device: "phone", browser: "safari", current: false },
      { device: "mac", browser: "safari", current: true },
    ]);
    expect(sessions[0]?.id).toMatch(/^[0-9a-f]{16}$/);
    expect(JSON.stringify(sessions)).not.toContain(mac);
    expect((await list(phone)).find((each) => each.current)?.device).toBe("phone");
  });

  it("schreibt `last_seen` höchstens alle 5 min", async () => {
    const { mac } = await twoSessions();
    const seen = async () => (await list(mac)).find((each) => each.current)?.lastSeen;
    // Setup um T0, das Telefon eine Minute später: nach weiteren 3 min (4 min seit T0) noch derselbe Wert
    const first = await seen();
    core.clock.advance(3 * 60_000);
    expect(await seen()).toBe(first);
    core.clock.advance(2 * 60_000);
    expect(await seen()).toBe(core.clock.now());
  });

  it("meldet eine Sitzung ab; die eigene löscht das Cookie, fremde IDs ergeben 404", async () => {
    const { mac, phone } = await twoSessions();
    const jonas = userSession(core);
    const jonasId = (await list(jonas.cookie))[0]?.id ?? "";
    const foreign = await as(mac, "DELETE", `/api/v1/auth/sessions/${jonasId}`);
    expect(foreign.statusCode).toBe(404);
    expect(foreign.json().code).toBe("session-not-found");
    const phoneId = (await list(mac)).find((each) => !each.current)?.id ?? "";
    expect((await as(mac, "DELETE", `/api/v1/auth/sessions/${phoneId}`)).statusCode).toBe(200);
    expect((await info(phone)).json().session.user).toBeNull();
    const own = (await list(mac))[0]?.id ?? "";
    const self = await as(mac, "DELETE", `/api/v1/auth/sessions/${own}`);
    expect(self.statusCode).toBe(200);
    expect(self.cookies.find((c) => c.name === "voltgate_session")?.value).toBe("");
    expect((await info(mac)).json().session.user).toBeNull();
    expect(core.logs.join("\n")).toContain('msg="sessions ended" user=admin count=1');
  });

  it("„alle anderen abmelden“ schließt deren WebSocket mit 4401; ohne `others` 400", async () => {
    const { mac, phone } = await twoSessions();
    const address = await core.app.listen({ host: "127.0.0.1", port: 0 });
    const socket = new WebSocket(`${address.replace("http", "ws")}/api/v1/ws`, {
      headers: { cookie: `voltgate_session=${phone}`, origin: address },
    });
    sockets.push(socket);
    const closed: { code?: number } = {};
    socket.on("close", (code) => (closed.code = code));
    socket.on("error", () => undefined);
    await new Promise((resolve) => socket.on("open", resolve));
    expect((await as(mac, "DELETE", "/api/v1/auth/sessions")).statusCode).toBe(400);
    expect((await as(mac, "DELETE", "/api/v1/auth/sessions?others=true")).statusCode).toBe(200);
    await waitFor(() => closed.code !== undefined);
    expect(closed.code).toBe(4401);
    expect((await list(mac)).map((each) => each.current)).toEqual([true]);
  });

  it("Token und anonym 401; mit Startpasswort ist Abmelden gesperrt (403)", async () => {
    const { mac } = await twoSessions();
    const created = await core.app.inject({
      ...{ method: "POST", url: "/api/v1/auth/tokens", headers: ORIGIN },
      cookies: { voltgate_session: mac },
      payload: { name: "HA", scope: "admin" },
    });
    const bearer = { authorization: `Bearer ${created.json<{ token: string }>().token}` };
    const viaToken = await core.app.inject({ url: "/api/v1/auth/sessions", headers: bearer });
    expect(viaToken.statusCode).toBe(401);
    expect((await core.app.inject({ url: "/api/v1/auth/sessions" })).statusCode).toBe(401);
    const lea = userSession(core, { login: "lea", name: "Lea", passwordChange: true });
    expect((await as(lea.cookie, "GET", "/api/v1/auth/sessions")).statusCode).toBe(200);
    const locked = await as(lea.cookie, "DELETE", "/api/v1/auth/sessions?others=true");
    expect(locked.statusCode).toBe(403);
    expect(locked.json().code).toBe("password-change-required");
  });

  it("nach dem Passwortwechsel trägt die neue Sitzung Gerät und Browser der alten", async () => {
    const { phone } = await twoSessions();
    const changed = await changePassword(phone, { current: "geheim123", password: "neu-geheim-1" });
    expect(changed.statusCode).toBe(200);
    const sessions = await list(sessionCookie(changed));
    expect(sessions).toHaveLength(1);
    expect(sessions[0]).toMatchObject({ device: "phone", browser: "safari", current: true });
  });
});
