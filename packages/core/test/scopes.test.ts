// Zugriffsstufe jeder Route aus der OpenAPI-Spezifikation (→ ADR-020): ohne Anmeldung, mit Tokens
// und als User. Alle Anfragen gehen ohne Body raus: 401 und 403 kommen vor jeder Prüfung des Inhalts
import type { Scope } from "@voltgate/sdk/schema";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import WebSocket from "ws";
import { setupAdmin, startTestCore, userSession, type TestCore } from "./helpers.js";

type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
interface Route {
  key: string;
  method: Method;
  url: string;
  scope: Scope | undefined;
}

/** Routen ohne Stufe; eine neue gehört nur mit Absicht in diese Liste */
const PUBLIC_ROUTES = [
  "DELETE /api/v1/addons/{id}/routes/{*}",
  "GET /addons/{id}/{version}/{*}",
  "GET /api/v1/addons/{id}/routes/{*}",
  "GET /api/v1/i18n",
  "GET /api/v1/i18n/{lang}",
  "GET /api/v1/system/health",
  "GET /api/v1/system/info",
  "GET /vendor/{version}/{*}",
  "PATCH /api/v1/addons/{id}/routes/{*}",
  "POST /api/v1/addons/{id}/routes/{*}",
  "POST /api/v1/auth/login",
  "POST /api/v1/auth/logout",
  "POST /api/v1/auth/setup",
  "PUT /api/v1/addons/{id}/routes/{*}",
];

/** Routen mit `grant`: Ein User kommt bis zur Freigabe, dafür braucht die Anfrage einen gültigen Body */
const GRANT_BODIES: Record<string, object> = {
  "POST /api/v1/assets/{id}/outlook/preview": { targets: {} },
  "POST /api/v1/devices/{id}/commands": { capability: "switch@1", name: "set", args: { on: true } },
  "PUT /api/v1/consumers/{id}/mode": { mode: "on" },
  "PUT /api/v1/strategies/{addon}/{id}/targets/{node}": { enabled: true, config: {} },
};

let core: TestCore;
let routes: Route[];
let user: Record<string, string>;
const tokens = {} as Record<"read" | "control", Record<string, string>>;

function specRoutes(): Route[] {
  const { paths } = core.app.swagger() as {
    paths: Record<string, Record<string, { "x-voltgate-scope"?: Scope }>>;
  };
  return Object.entries(paths).flatMap(([path, methods]) =>
    Object.entries(methods).map(([name, operation]) => {
      const method = name.toUpperCase() as Method;
      // `1` passt auf Kennungen, Zahlen und Versionen
      const url = path.replace(/\{[^}]+\}/g, "1");
      return { key: `${method} ${path}`, method, url, scope: operation["x-voltgate-scope"] };
    }),
  );
}

beforeAll(async () => {
  core = await startTestCore();
  await setupAdmin(core);
  for (const scope of ["read", "control"] as const) {
    const { token } = core.ctx.auth.tokens.create(null, scope, scope);
    tokens[scope] = { authorization: `Bearer ${token}` };
  }
  const { cookie } = userSession(core);
  user = { cookie: `voltgate_session=${cookie}`, origin: "http://localhost" };
  routes = specRoutes();
});
afterAll(() => core.stop());

const withScope = (...scopes: Scope[]) => routes.filter((r) => r.scope && scopes.includes(r.scope));

/** Routen, die anders antworten als erwartet, mit ihrer Antwort */
async function deviations(
  list: Route[],
  headers: Record<string, string>,
  expected: string,
  bodies: Record<string, object> = {},
): Promise<string[]> {
  expect(list.length).toBeGreaterThan(0);
  const wrong: string[] = [];
  for (const { key, method, url } of list) {
    const payload = bodies[key];
    const response = await core.app.inject({ method, url, headers, ...(payload && { payload }) });
    const got = `${response.statusCode} ${response.body && response.json().code}`;
    if (got !== expected) wrong.push(`${key}: ${got}`);
  }
  return wrong;
}

describe("Stufe jeder Route", () => {
  it("jede Route der Spezifikation hat eine Stufe oder steht in der Liste ohne Stufe", () => {
    const open = routes.filter((route) => route.scope === undefined).map((route) => route.key);
    expect(open.sort()).toEqual(PUBLIC_ROUTES);
    expect(withScope("read", "control", "admin")).toHaveLength(routes.length - open.length);
    expect(routes.length - open.length).toBeGreaterThanOrEqual(103);
  });

  it("ohne Anmeldung, Lesen ohne Anmeldung aus: überall 401", async () => {
    core.ctx.auth.publicRead = false;
    const all = withScope("read", "control", "admin");
    expect(await deviations(all, {}, "401 unauthorized")).toEqual([]);
  });

  it("ohne Anmeldung, Lesen ohne Anmeldung an: control und admin 401", async () => {
    core.ctx.auth.publicRead = true;
    expect(await deviations(withScope("control", "admin"), {}, "401 unauthorized")).toEqual([]);
  });

  it("Token `read`: control und admin 403; Token `control`: admin 403", async () => {
    const upper = withScope("control", "admin");
    expect(await deviations(upper, tokens.read, "403 forbidden")).toEqual([]);
    expect(await deviations(withScope("admin"), tokens.control, "403 forbidden")).toEqual([]);
  });

  it("User-Sitzung: control und admin 403, an Routen mit `grant` nach der Freigabe", async () => {
    const upper = withScope("control", "admin");
    const granted = upper.filter((route) => route.key in GRANT_BODIES);
    expect(granted.map((route) => route.key).sort()).toEqual(Object.keys(GRANT_BODIES).sort());
    // Eine neue Route mit `grant` antwortet hier mit 400 oder `not-granted` und gehört in die Tabelle
    const plain = upper.filter((route) => !(route.key in GRANT_BODIES));
    expect(await deviations(plain, user, "403 forbidden")).toEqual([]);
    expect(await deviations(granted, user, "403 not-granted", GRANT_BODIES)).toEqual([]);
  });

  it("die nötige Stufe kommt durch: Token `control` und Lesen ohne Anmeldung", async () => {
    core.ctx.auth.publicRead = true;
    const mode = { method: "PUT", url: "/api/v1/consumers/1/mode" } as const;
    // Ohne Body: 400 statt 403
    const response = await core.app.inject({ ...mode, headers: tokens.control });
    expect(response.statusCode).toBe(400);
    expect((await core.app.inject({ url: "/api/v1/assets" })).statusCode).toBe(200);
  });

  it("/api/v1/ws (nicht in der Spezifikation): Upgrade ohne Anmeldung 401", async () => {
    expect(routes.some((route) => route.url === "/api/v1/ws")).toBe(false);
    core.ctx.auth.publicRead = false;
    const address = await core.app.listen({ host: "127.0.0.1", port: 0 });
    const upgrade = (headers: Record<string, string>) =>
      new Promise<number>((resolve) => {
        const socket = new WebSocket(`${address.replace("http", "ws")}/api/v1/ws`, { headers });
        const done = (status: number) => {
          resolve(status);
          socket.terminate();
        };
        socket.on("unexpected-response", (_request, response) => done(response.statusCode ?? 0));
        socket.on("open", () => done(101));
        socket.on("error", () => undefined);
      });
    expect(await upgrade({})).toBe(401);
    expect(await upgrade(tokens.read)).toBe(101);
    // Stufe vor Origin: eine gültige Sitzung von fremder Seite scheitert an der Origin
    expect(await upgrade({ ...user, origin: "http://evil.example" })).toBe(403);
  });
});
