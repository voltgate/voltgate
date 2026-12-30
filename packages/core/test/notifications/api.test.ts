// Benachrichtigungen je Gerät: Rechte je Route und Meldung, 404/422, WS-Thema, Weg vom Lauf bis zur
// verbrauchten Regel
import type { AssetNotifications, Scope } from "@voltgate/sdk/schema";
import { afterEach, describe, expect, it } from "vitest";
import {
  BUNDLED_DIR,
  HELLO_DIST,
  setupAdmin,
  startTestCore,
  userSession,
  waitFor,
  zipAddon,
  type TestCore,
} from "../helpers.js";

let core: TestCore | undefined;

afterEach(async () => {
  await core?.stop();
  core = undefined;
});

type Method = "GET" | "PUT" | "POST" | "DELETE";
const SAME_ORIGIN = { origin: "http://localhost:80", host: "localhost:80" };

function client(c: TestCore, auth: { cookie?: string; token?: string } = {}) {
  const headers = {
    ...SAME_ORIGIN,
    ...(auth.cookie && { cookie: `voltgate_session=${auth.cookie}` }),
    ...(auth.token && { authorization: `Bearer ${auth.token}` }),
  };
  return (method: Method, url: string, payload?: object) =>
    c.app.inject({ method, url, headers, ...(payload ? { payload } : {}) });
}

const sim = (type: string, name: string) => ({ addon: "simulator", type, name, config: {} });

async function plant() {
  core = await startTestCore({ bundledAddonsDir: BUNDLED_DIR });
  const cookie = await setupAdmin(core);
  const admin = client(core, { cookie });
  const create = async (device: object, asset: object) => {
    const response = await admin("POST", "/api/v1/assets", { device, assets: [asset] });
    expect(response.statusCode, response.body).toBe(201);
  };
  await create(sim("sim-switch", "Plug"), { function: "consumer", name: "Plug", switchable: true });
  await create(sim("sim-charger", "Box"), { function: "consumer", name: "Wallbox" });
  await create(sim("sim-house", "Haus"), { function: "measurement", name: "Zaehler" });
  const token = (scope: Scope) =>
    client(core!, { token: core!.ctx.auth.tokens.create(null, scope, scope).token });
  const user = client(core, { cookie: userSession(core).cookie });
  return { core, cookie, admin, user, token, anon: client(core) };
}

const base = (id: string) => `/api/v1/assets/${id}/notifications`;
const rule = (id: string, kind: string) => `${base(id)}/rules/${kind}`;
const RUN = { threshold: 5, delay: 10 };

/** Status und Code einer Antwort, z. B. `403 forbidden` */
async function answer(response: Promise<{ statusCode: number; body: string }>): Promise<string> {
  const { statusCode, body } = await response;
  const { code } = JSON.parse(body) as { code?: string };
  return code ? `${statusCode} ${code}` : String(statusCode);
}

describe("/api/v1/assets/:id/notifications", () => {
  it("liefert Meldungen mit Vorgaben, Erkennung und Zustellung", async () => {
    const { admin } = await plant();
    expect((await admin("GET", base("wallbox"))).json()).toEqual({
      asset: "wallbox",
      rules: [
        { kind: "started", mode: "off" },
        { kind: "finished", mode: "off" },
        { kind: "unreachable", mode: "always" },
      ],
      run: { source: "charger", threshold: 10, delay: 5 },
      running: false,
      delivery: "missing",
    });
    expect((await admin("GET", base("zaehler"))).json()).toMatchObject({
      rules: [{ kind: "unreachable", mode: "always" }],
      run: null,
    });
  });

  it("speichert Regel und Erkennung, meldet beides über das WS-Thema", async () => {
    const { core: c, admin } = await plant();
    const topics: unknown[] = [];
    c.ctx.events.subscribe("notifications", (payload) => void topics.push(payload));
    const saved = await admin("PUT", rule("plug", "finished"), { mode: "once" });
    expect(saved.statusCode, saved.body).toBe(200);
    expect(saved.json<AssetNotifications>().rules).toContainEqual({
      kind: "finished",
      mode: "once",
    });
    const run = await admin("PUT", `${base("plug")}/run`, RUN);
    expect(run.json<AssetNotifications>().run).toEqual({ source: "power", ...RUN });
    expect((await admin("GET", base("plug"))).json()).toEqual(run.json());
    expect(topics).toEqual([{ asset: null }, { asset: "plug" }, { asset: "plug" }]);
  });

  it("Admin und Token `admin` ändern alles", async () => {
    const { admin, token } = await plant();
    for (const api of [admin, token("admin")]) {
      for (const kind of ["started", "finished", "unreachable"])
        expect(await answer(api("PUT", rule("plug", kind), { mode: "off" })), kind).toBe("200");
      expect(await answer(api("PUT", `${base("plug")}/run`, RUN))).toBe("200");
    }
  });

  it("Benutzer ändern nur „Gestartet“ und „Fertig“, auch ohne Freigabe", async () => {
    const { user } = await plant();
    expect(await answer(user("GET", base("plug")))).toBe("200");
    for (const kind of ["started", "finished"])
      expect(await answer(user("PUT", rule("plug", kind), { mode: "once" })), kind).toBe("200");
    for (const kind of ["unreachable", "planMissed"])
      expect(await answer(user("PUT", rule("plug", kind), { mode: "off" })), kind).toBe(
        "403 forbidden",
      );
    expect(await answer(user("PUT", `${base("plug")}/run`, RUN))).toBe("403 forbidden");
  });

  it("Tokens `read` und `control` lesen nur", async () => {
    const { token } = await plant();
    for (const scope of ["read", "control"] as const) {
      const api = token(scope);
      expect(await answer(api("GET", base("plug"))), scope).toBe("200");
      const change = api("PUT", rule("plug", "finished"), { mode: "once" });
      expect(await answer(change), scope).toBe("403 forbidden");
      expect(await answer(api("PUT", `${base("plug")}/run`, RUN)), scope).toBe("403 forbidden");
    }
  });

  it("ohne Anmeldung nur lesen, ohne „Lesen ohne Anmeldung“ gar nichts", async () => {
    const { core: c, anon, admin } = await plant();
    const change = () => anon("PUT", rule("plug", "finished"), { mode: "once" });
    expect(await answer(anon("GET", base("plug")))).toBe("200");
    expect(await answer(change())).toBe("403 forbidden");
    expect(await answer(anon("PUT", `${base("plug")}/run`, RUN))).toBe("401 unauthorized");
    c.ctx.auth.publicRead = false;
    expect(await answer(anon("GET", base("plug")))).toBe("401 unauthorized");
    expect(await answer(change())).toBe("401 unauthorized");
    const rules = (await admin("GET", base("plug"))).json<AssetNotifications>().rules;
    expect(rules).toContainEqual({ kind: "finished", mode: "off" });
  });

  it("nach einem Startpasswort und von fremder Seite ist Ändern gesperrt", async () => {
    const { core: c, cookie } = await plant();
    const started = userSession(c, { login: "neu", passwordChange: true });
    const api = client(c, { cookie: started.cookie });
    const url = rule("plug", "finished");
    expect(await answer(api("PUT", url, { mode: "once" }))).toBe("403 password-change-required");
    const foreign = c.app.inject({
      ...{ method: "PUT", url, payload: { mode: "once" } },
      headers: { cookie: `voltgate_session=${cookie}`, origin: "http://evil.example" },
    });
    expect((await foreign).statusCode).toBe(403);
  });

  it("404 ohne Gerät, 422 für fremde Meldungen, 400 für ungültige Werte", async () => {
    const { admin, user } = await plant();
    const mode = { mode: "once" };
    expect(await answer(admin("GET", base("weg")))).toBe("404 asset-not-found");
    expect(await answer(user("PUT", rule("weg", "finished"), mode))).toBe("404 asset-not-found");
    expect(await answer(admin("PUT", `${base("weg")}/run`, RUN))).toBe("404 asset-not-found");
    const invalid = "422 notification-kind-invalid";
    expect(await answer(admin("PUT", rule("zaehler", "finished"), mode))).toBe(invalid);
    expect(await answer(admin("PUT", rule("plug", "planMissed"), mode))).toBe(invalid);
    expect(await answer(admin("PUT", `${base("zaehler")}/run`, RUN))).toBe(invalid);
    for (const [url, body] of [
      [rule("plug", "finished"), { mode: "manchmal" }],
      [rule("plug", "unbekannt"), mode],
      [`${base("plug")}/run`, { threshold: 0, delay: 5 }],
      [`${base("plug")}/run`, { threshold: 10, delay: 61 }],
    ] as const)
      expect((await admin("PUT", url, body)).statusCode, url).toBe(400);
  });

  it("Regeln verschwinden mit dem Gerät", async () => {
    const { core: c, admin } = await plant();
    await admin("PUT", rule("plug", "finished"), { mode: "always" });
    expect((await admin("DELETE", "/api/v1/assets/plug")).statusCode).toBe(200);
    expect(c.ctx.db.prepare("SELECT * FROM asset_notifications").all()).toEqual([]);
  });

  it("ein Zustell-Addon meldet seine Kanäle; deaktiviert gilt die Zustellung als fehlend", async () => {
    const { core: c, admin, cookie } = await plant();
    const uploaded = await c.app.inject({
      ...{ method: "POST", url: "/api/v1/addons", payload: Buffer.from(zipAddon(HELLO_DIST)) },
      headers: {
        ...{ ...SAME_ORIGIN, cookie: `voltgate_session=${cookie}` },
        "content-type": "application/zip",
      },
    });
    expect(uploaded.statusCode, uploaded.body).toBeLessThan(300);
    const enable = (enabled: boolean) =>
      admin("PUT", "/api/v1/addons/hello-worker/enabled", { enabled, confirm: true });
    await enable(true);
    await waitFor(() => c.ctx.addons.host.isRunning("hello-worker"));
    const delivery = async () =>
      (await admin("GET", base("plug"))).json<AssetNotifications>().delivery;
    const report = (channels: number) =>
      admin("POST", "/api/v1/addons/hello-worker/routes/notifications", { channels });
    expect(await delivery()).toBe("missing");
    expect((await report(0)).statusCode).toBe(200);
    expect(await delivery()).toBe("no-channel");
    await report(2);
    expect(await delivery()).toBe("ready");

    await admin("PUT", rule("plug", "finished"), { mode: "once" });
    const text = { key: "core.event.consumerFinishedNoEnergy" };
    expect(c.ctx.bus.emit("core", "consumer.finished", text, {}, ["plug"]).notify).toBe(true);
    const { rules } = (await admin("GET", base("plug"))).json<AssetNotifications>();
    expect(rules).toContainEqual({ kind: "finished", mode: "off" });

    await enable(false);
    expect(await delivery()).toBe("missing");
  });
});
