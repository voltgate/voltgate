import { afterEach, describe, expect, it } from "vitest";
import {
  HELLO_DIST,
  setupAdmin,
  startTestCore,
  waitFor,
  zipAddon,
  type TestCore,
} from "../helpers.js";

let core: TestCore | undefined;

afterEach(async () => {
  await core?.stop();
  core = undefined;
});

async function adminCore() {
  core = await startTestCore();
  const cookie = await setupAdmin(core);
  const headers = {
    cookie: `voltgate_session=${cookie}`,
    origin: "http://localhost:80",
    host: "localhost:80",
  };
  return { core, headers };
}

type Ctx = Awaited<ReturnType<typeof adminCore>>;

async function upload({ core, headers }: Ctx, zip: Uint8Array) {
  return core.app.inject({
    method: "POST",
    url: "/api/v1/addons",
    headers: { ...headers, "content-type": "application/zip" },
    payload: Buffer.from(zip),
  });
}

async function enable({ core, headers }: Ctx, id: string, confirm?: boolean) {
  return core.app.inject({
    method: "PUT",
    url: `/api/v1/addons/${id}/enabled`,
    headers,
    payload: { enabled: true, confirm },
  });
}

async function state({ core }: Ctx, id: string) {
  const response = await core.app.inject({ method: "GET", url: `/api/v1/addons/${id}` });
  return response.json().status.state as string;
}

async function installRunning(ctx: Ctx, manifest: Record<string, unknown> = {}) {
  const id = (manifest.id as string | undefined) ?? "hello-worker";
  expect((await upload(ctx, zipAddon(HELLO_DIST, manifest))).statusCode).toBe(201);
  expect((await enable(ctx, id, true)).statusCode).toBe(200);
  await waitFor(async () => (await state(ctx, id)) === "running");
  return id;
}

type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

function route(ctx: Ctx, method: Method, path: string, auth = true, payload?: object) {
  return ctx.core.app.inject({
    method,
    url: `/api/v1/addons/hello-worker/routes${path}`,
    headers: auth ? ctx.headers : {},
    ...(payload ? { payload } : {}),
  });
}

describe("Addon-API", () => {
  it("installiert per ZIP (Stufe local, inaktiv) und verlangt die Bestätigung der Berechtigungen", async () => {
    const ctx = await adminCore();
    const installed = await upload(ctx, zipAddon(HELLO_DIST));
    expect(installed.statusCode).toBe(201);
    expect(installed.json().addon).toMatchObject({
      id: "hello-worker",
      tier: "local",
      enabled: false,
      confirmRequired: true,
    });
    const refused = await enable(ctx, "hello-worker");
    expect(refused.statusCode).toBe(409);
    expect(refused.json()).toMatchObject({
      code: "confirm-required",
      details: { permissions: { upload: { maxMb: 1 } } },
    });
    expect((await enable(ctx, "hello-worker", true)).statusCode).toBe(200);
    await waitFor(async () => (await state(ctx, "hello-worker")) === "running");
  });

  it("verlangt die Bestätigung auch bei permissions.history = write", async () => {
    const ctx = await adminCore();
    const zip = zipAddon(HELLO_DIST, { permissions: { history: "write" } });
    const installed = (await upload(ctx, zip)).json().addon;
    expect(installed.confirmRequired).toBe(true);
    // Strategien aus dem Manifest stehen auch am inaktiven Addon
    expect(installed).toMatchObject({ enabled: false, strategies: ["hello"] });
    const refused = await enable(ctx, "hello-worker");
    expect(refused.statusCode).toBe(409);
    expect(refused.json()).toMatchObject({
      code: "confirm-required",
      details: { permissions: { history: "write" } },
    });
  });

  it("reicht Routen an den Worker weiter und prüft die Stufe pro Route", async () => {
    const ctx = await adminCore();
    await installRunning(ctx);
    expect((await route(ctx, "GET", "/greeting", false)).json()).toEqual({ greeting: "Hallo" });
    expect((await route(ctx, "POST", "/counter", false)).statusCode).toBe(401);
    const counter = await route(ctx, "POST", "/counter");
    expect(counter.statusCode).toBe(201);
    expect(counter.json()).toEqual({ counter: 1 });
    expect((await route(ctx, "GET", "/items/a%20b?x=1")).json()).toEqual({
      id: "a b",
      query: { x: "1" },
    });
    expect((await route(ctx, "GET", "/missing")).json()).toMatchObject({ code: "item-missing" });
    expect((await route(ctx, "GET", "/fail")).json()).toMatchObject({ code: "addon-error" });
    expect((await route(ctx, "GET", "/nope")).statusCode).toBe(404);
    expect((await route(ctx, "POST", "/greeting")).statusCode).toBe(405);
  });

  it("reicht PUT, PATCH und DELETE mit Parameter und Body bis zum Worker und zurück", async () => {
    const ctx = await adminCore();
    await installRunning(ctx);
    for (const method of ["PUT", "PATCH"] as const) {
      const body = { name: "neu", values: [1, 2] };
      const response = await route(ctx, method, "/items/a%20b", true, body);
      expect(response.statusCode, response.body).toBe(200);
      expect(response.json()).toEqual({ method, id: "a b", body });
    }
    const removed = await route(ctx, "DELETE", "/items/7");
    expect(removed.json()).toEqual({ method: "DELETE", id: "7", body: null });
    for (const method of ["PUT", "PATCH", "DELETE"] as const) {
      const anonymous = await route(ctx, method, "/items/7", false);
      expect([anonymous.statusCode, anonymous.json().code]).toEqual([401, "unauthorized"]);
      const missing = await route(ctx, method, "/greeting");
      expect([missing.statusCode, missing.json().code]).toEqual([405, "method-not-allowed"]);
    }
  });

  it("liefert Schema und Werte der Settings, ein Secret nie im Klartext", async () => {
    const ctx = await adminCore();
    await upload(ctx, zipAddon(HELLO_DIST));
    const get = (id: string) =>
      ctx.core.app.inject({
        ...{ method: "GET", url: `/api/v1/addons/${id}/settings`, headers: ctx.headers },
      });
    const initial = await get("hello-worker");
    expect(initial.statusCode, initial.body).toBe(200);
    const { schema, values } = initial.json();
    expect(schema.fields.map((field: { key: string }) => field.key)).toContain("token");
    expect(values).toMatchObject({ greeting: "Hallo", power: 1800, token: { set: false } });
    const payload = { values: { greeting: "Servus", cloud: true, token: "geheim-token" } };
    const url = "/api/v1/addons/hello-worker/settings";
    await ctx.core.app.inject({ method: "PUT", url, headers: ctx.headers, payload });
    const saved = await get("hello-worker");
    expect(saved.json().values).toMatchObject({ greeting: "Servus", token: { set: true } });
    expect(saved.body).not.toContain("geheim-token");
    // Auch nicht versiegelt
    expect(saved.body).not.toContain("enc:v1:");
    expect((await get("weg")).statusCode).toBe(404);
  });

  it("speichert Settings, maskiert Secrets und meldet sie dem Worker", async () => {
    const ctx = await adminCore();
    await installRunning(ctx);
    const url = "/api/v1/addons/hello-worker/settings";
    const invalid = await ctx.core.app.inject({
      method: "PUT",
      url,
      headers: ctx.headers,
      payload: { values: { power: 5, cloud: true } },
    });
    expect(invalid.statusCode).toBe(422);
    expect(invalid.json().details.fields).toEqual({
      power: { code: "step", params: { step: 10 } },
      token: { code: "required" },
    });
    const values = { greeting: "Servus", cloud: true, token: "geheim" };
    const saved = await ctx.core.app.inject({
      method: "PUT",
      url,
      headers: ctx.headers,
      payload: { values },
    });
    expect(saved.statusCode).toBe(200);
    expect(saved.json().values).toMatchObject({
      greeting: "Servus",
      token: { set: true },
      power: 1800,
    });
    expect(
      JSON.stringify(ctx.core.ctx.db.prepare("SELECT settings FROM addons").get()),
    ).not.toContain("geheim");
    await waitFor(async () => (await route(ctx, "GET", "/greeting")).json().greeting === "Servus");
    const unchanged = await ctx.core.app.inject({
      method: "PUT",
      url,
      headers: ctx.headers,
      payload: { values: { token: { set: true } } },
    });
    expect(unchanged.json().values.token).toEqual({ set: true });
  });

  it("nimmt Uploads mit Größenlimit an und verweigert sie ohne Berechtigung", async () => {
    const ctx = await adminCore();
    await installRunning(ctx);
    const send = (id: string, size: number) =>
      ctx.core.app.inject({
        method: "POST",
        url: `/api/v1/addons/${id}/uploads?name=../daten.csv`,
        headers: { ...ctx.headers, "content-type": "application/octet-stream" },
        payload: Buffer.alloc(size, 1),
      });
    const ok = await send("hello-worker", 1000);
    expect(ok.statusCode).toBe(201);
    expect(ok.json()).toEqual({ name: "daten.csv", size: 1000 });
    await waitFor(async () => (await route(ctx, "GET", "/upload")).json().last?.size === 1000);
    expect((await send("hello-worker", 1024 * 1024 + 1)).statusCode).toBe(413);
    await installRunning(ctx, {
      id: "other",
      name: "other.name",
      description: "other.description",
      permissions: {},
      views: [],
    });
    expect((await send("other", 10)).json()).toMatchObject({ code: "upload-not-permitted" });
  });

  it("meldet einen Absturz beim Start als failed; andere Addons laufen weiter", async () => {
    const ctx = await adminCore();
    await installRunning(ctx);
    const crash = {
      id: "crasher",
      name: "crasher.name",
      description: "crasher.description",
      views: [],
      permissions: {},
    };
    expect((await upload(ctx, zipAddon(HELLO_DIST, crash))).statusCode).toBe(201);
    await ctx.core.app.inject({
      method: "PUT",
      url: "/api/v1/addons/crasher/settings",
      headers: ctx.headers,
      payload: { values: { mode: "crash" } },
    });
    await enable(ctx, "crasher");
    await waitFor(async () => (await state(ctx, "crasher")) === "failed");
    const info = (
      await ctx.core.app.inject({ method: "GET", url: "/api/v1/addons/crasher" })
    ).json();
    expect(info.status.error).toContain("crash requested");
    expect(await state(ctx, "hello-worker")).toBe("running");
    expect((await route(ctx, "GET", "/greeting")).statusCode).toBe(200);
  });

  it("deaktiviert und löscht; i18n enthält die Texte installierter Addons", async () => {
    const ctx = await adminCore();
    await installRunning(ctx);
    const de = await ctx.core.app.inject({ method: "GET", url: "/api/v1/i18n/de" });
    expect(de.json()["hello-worker.name"]).toBe("Hallo Worker");
    const off = await ctx.core.app.inject({
      method: "PUT",
      url: "/api/v1/addons/hello-worker/enabled",
      headers: ctx.headers,
      payload: { enabled: false },
    });
    expect(off.json().status.state).toBe("disabled");
    expect((await route(ctx, "GET", "/greeting")).json()).toMatchObject({
      code: "addon-not-running",
    });
    const removed = await ctx.core.app.inject({
      method: "DELETE",
      url: "/api/v1/addons/hello-worker",
      headers: ctx.headers,
    });
    expect(removed.statusCode).toBe(200);
    expect(
      (await ctx.core.app.inject({ method: "GET", url: "/api/v1/addons" })).json().addons,
    ).toEqual([]);
    const after = await ctx.core.app.inject({ method: "GET", url: "/api/v1/i18n/de" });
    expect(after.json()["hello-worker.name"]).toBeUndefined();
  });

  it("lehnt ungültige Pakete mit Code ab", async () => {
    const ctx = await adminCore();
    const response = await upload(ctx, zipAddon(HELLO_DIST, { engines: { voltgate: "^2.0.0" } }));
    expect(response.statusCode).toBe(409);
    expect(response.json().code).toBe("engine-incompatible");
    const unauth = await ctx.core.app.inject({
      method: "POST",
      url: "/api/v1/addons",
      headers: { "content-type": "application/zip" },
      payload: Buffer.from(zipAddon(HELLO_DIST)),
    });
    expect(unauth.statusCode).toBe(401);
  });
});
