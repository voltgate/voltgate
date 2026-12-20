import { afterEach, describe, expect, it } from "vitest";
import {
  sessionCookie,
  setupAdmin,
  startTestCore,
  userSession,
  type TestCore,
} from "../helpers.js";

let core: TestCore;
afterEach(async () => core?.stop());

const ORIGIN = { host: "voltgate.local", origin: "http://voltgate.local" };
const START_PASSWORD = /^[a-z]+-[a-z]+-[a-z]+-\d{4}$/;

type Method = "GET" | "POST" | "PUT" | "DELETE";

function as(cookie: string | null, method: Method, url: string, payload?: object) {
  return core.app.inject({
    ...{ method, url, headers: ORIGIN },
    ...(cookie && { cookies: { voltgate_session: cookie } }),
    ...(payload && { payload }),
  });
}

async function adminCore() {
  core = await startTestCore();
  return setupAdmin(core);
}

async function createUser(admin: string, body: object) {
  const response = await as(admin, "POST", "/api/v1/users", body);
  expect(response.statusCode).toBe(201);
  return response.json<{ user: { id: number; login: string }; password: string }>();
}

describe("/api/v1/users", () => {
  it("legt Benutzer mit Startpasswort an; der Anmeldename wird klein gespeichert", async () => {
    const admin = await adminCore();
    const { user, password } = await createUser(admin, {
      ...{ name: "Jonas Keller", login: "Jonas", role: "user" },
    });
    expect(password).toMatch(START_PASSWORD);
    expect(user).toEqual({
      ...{ id: 2, name: "Jonas Keller", login: "jonas", role: "user" },
      ...{ passwordChange: true, lastLogin: null, grants: [] },
    });
    const list = await as(admin, "GET", "/api/v1/users");
    expect(list.json().users.map((u: { login: string }) => u.login)).toEqual(["admin", "jonas"]);
    expect(list.body).not.toContain(password);
    const logs = core.logs.join("\n");
    expect(logs).toContain('msg="user created" user=jonas role=user by=admin');
    expect(logs).not.toContain(password);
    const login = await core.app.inject({
      method: "POST",
      url: "/api/v1/auth/login",
      payload: { login: "JONAS", password },
    });
    const info = await as(sessionCookie(login), "GET", "/api/v1/system/info");
    expect(info.json().session).toMatchObject({ scope: "read", user: { passwordChange: true } });
  });

  it("login-exists auch bei anderer Groß-/Kleinschreibung; ungültige Zeichen → 400", async () => {
    const admin = await adminCore();
    const taken = await as(admin, "POST", "/api/v1/users", {
      ...{ name: "Zweiter", login: "ADMIN", role: "user" },
    });
    expect(taken.statusCode).toBe(409);
    expect(taken.json().code).toBe("login-exists");
    const invalid = await as(admin, "POST", "/api/v1/users", {
      ...{ name: "Lea", login: "lea keller", role: "user" },
    });
    expect(invalid.statusCode).toBe(400);
    const { user } = await createUser(admin, { name: "Lea", login: "lea", role: "user" });
    const rename = await as(admin, "PUT", `/api/v1/users/${user.id}`, { login: "Admin" });
    expect(rename.json().code).toBe("login-exists");
  });

  it("ein Rollenwechsel wirkt bei der nächsten Anfrage", async () => {
    const admin = await adminCore();
    const jonas = userSession(core);
    expect((await as(jonas.cookie, "GET", "/api/v1/users")).statusCode).toBe(403);
    const changed = await as(admin, "PUT", `/api/v1/users/${jonas.id}`, {
      ...{ role: "admin", name: "Jonas K." },
    });
    expect(changed.json()).toMatchObject({ role: "admin", name: "Jonas K.", login: "jonas" });
    expect((await as(jonas.cookie, "GET", "/api/v1/users")).statusCode).toBe(200);
    expect(core.logs.join("\n")).toContain('msg="user changed" user=jonas role=admin by=admin');
  });

  it("Herabstufen beendet die Sitzungen, ein neuer Name nicht", async () => {
    const admin = await adminCore();
    const mara = userSession(core, { role: "admin", login: "mara" });
    const renamed = await as(admin, "PUT", `/api/v1/users/${mara.id}`, { name: "Mara K." });
    expect(renamed.statusCode).toBe(200);
    expect((await as(mara.cookie, "GET", "/api/v1/users")).statusCode).toBe(200);
    const demoted = await as(admin, "PUT", `/api/v1/users/${mara.id}`, { role: "user" });
    expect(demoted.json()).toMatchObject({ role: "user" });
    expect((await as(mara.cookie, "GET", "/api/v1/users")).statusCode).toBe(401);
    expect((await as(admin, "GET", "/api/v1/users")).statusCode).toBe(200);
  });

  it("wer sich selbst herabstuft, wird abgemeldet", async () => {
    await adminCore();
    const mara = userSession(core, { role: "admin", login: "mara" });
    const demoted = await as(mara.cookie, "PUT", `/api/v1/users/${mara.id}`, { role: "user" });
    expect(demoted.statusCode).toBe(200);
    const info = await as(mara.cookie, "GET", "/api/v1/system/info");
    expect(info.json().session.authenticated).toBe(false);
  });

  it("der letzte Admin bleibt Admin; niemand löscht sich selbst", async () => {
    const admin = await adminCore();
    const demote = await as(admin, "PUT", "/api/v1/users/1", { role: "user" });
    expect(demote.statusCode).toBe(409);
    expect(demote.json().code).toBe("last-admin");
    const self = await as(admin, "DELETE", "/api/v1/users/1");
    expect(self.json().code).toBe("self-delete");
    const mara = userSession(core, { role: "admin", login: "mara" });
    const lastAdmin = await as(mara.cookie, "DELETE", "/api/v1/users/1");
    expect(lastAdmin.statusCode).toBe(200);
    expect(
      (await as(mara.cookie, "PUT", `/api/v1/users/${mara.id}`, { role: "user" })).json().code,
    ).toBe("last-admin");
    const missing = await as(mara.cookie, "DELETE", "/api/v1/users/9");
    expect(missing.json().code).toBe("user-not-found");
  });

  it("Zurücksetzen liefert ein neues Startpasswort und beendet die Sitzungen", async () => {
    const admin = await adminCore();
    const jonas = userSession(core);
    const reset = await as(admin, "POST", `/api/v1/users/${jonas.id}/password`);
    expect(reset.statusCode).toBe(200);
    expect(reset.json().password).toMatch(START_PASSWORD);
    const info = await as(jonas.cookie, "GET", "/api/v1/system/info");
    expect(info.json().session.authenticated).toBe(false);
    expect(core.ctx.auth.users.get(jonas.id)?.passwordChange).toBe(true);
    expect(core.logs.join("\n")).toContain('msg="user password reset" user=jonas by=admin');
    expect(core.logs.join("\n")).not.toContain(reset.json().password);
  });

  it("Löschen entfernt den Benutzer samt Sitzungen", async () => {
    const admin = await adminCore();
    const jonas = userSession(core);
    expect((await as(admin, "DELETE", `/api/v1/users/${jonas.id}`)).statusCode).toBe(200);
    const info = await as(jonas.cookie, "GET", "/api/v1/system/info");
    expect(info.json().session).toMatchObject({ authenticated: false, user: null });
    const sessions = core.ctx.db.prepare(
      "SELECT COUNT(*) AS n FROM auth_sessions WHERE user_id = ?",
    );
    expect(sessions.get(jonas.id)?.n).toBe(0);
    expect(core.logs.join("\n")).toContain('msg="user deleted" user=jonas by=admin');
  });

  it("nur Admins: anonym 401, User 403, Token control 403, Token admin erlaubt", async () => {
    const admin = await adminCore();
    const jonas = userSession(core);
    expect((await as(null, "GET", "/api/v1/users")).statusCode).toBe(401);
    expect((await as(jonas.cookie, "GET", "/api/v1/users")).statusCode).toBe(403);
    const token = async (scope: string) =>
      (await as(admin, "POST", "/api/v1/auth/tokens", { name: scope, scope })).json().token;
    const control = { authorization: `Bearer ${await token("control")}` };
    const byControl = await core.app.inject({ url: "/api/v1/users", headers: control });
    expect(byControl.statusCode).toBe(403);
    const adminToken = { authorization: `Bearer ${await token("admin")}` };
    const created = await core.app.inject({
      ...{ method: "POST", url: "/api/v1/users", headers: adminToken },
      payload: { name: "Lea", login: "lea", role: "user" },
    });
    expect(created.statusCode).toBe(201);
    expect(core.logs.join("\n")).toMatch(/msg="user created" user=lea role=user by=token:\d+/);
  });
});
