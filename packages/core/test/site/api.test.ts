import type { SiteLive, SiteNode, ViewList } from "@voltgate/sdk/schema";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { importMap, injectImportMap } from "../../src/addons/import-map.js";
import { siteCapabilities } from "../../src/server/routes/views.js";
import { VERSION } from "../../src/version.js";
import {
  BUNDLED_DIR,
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

type Method = "GET" | "POST" | "PUT" | "DELETE";

async function adminCore(file: Record<string, unknown> = {}) {
  core = await startTestCore({ bundledAddonsDir: BUNDLED_DIR, ...file });
  const cookie = await setupAdmin(core);
  const headers = {
    cookie: `voltgate_session=${cookie}`,
    origin: "http://localhost:80",
    host: "localhost:80",
  };
  const c = core;
  const api = (method: Method, url: string, payload?: object) =>
    c.app.inject({ method, url, headers, ...(payload ? { payload } : {}) });
  const install = (zip: Uint8Array) =>
    c.app.inject({
      method: "POST",
      url: "/api/v1/addons",
      headers: { ...headers, "content-type": "application/zip" },
      payload: Buffer.from(zip),
    });
  return { core: c, api, install };
}

function node(
  id: string,
  type: SiteNode["type"],
  parent: string | null,
  extra: Partial<SiteNode> = {},
): SiteNode {
  return { id, type, name: id, parent, settings: {}, ...extra };
}

describe("Anlage über die API", () => {
  it("speichert mit Version, meldet Konflikte und Fehler pro Knoten", async () => {
    const { api } = await adminCore();
    await api("POST", "/api/v1/devices", {
      addon: "simulator",
      type: "sim-grid",
      name: "Netz",
      config: {},
    });
    const nodes = [node("netz", "grid", null, { device: "netz", capability: "meter.power@1" })];
    expect((await api("GET", "/api/v1/site")).json()).toEqual({ version: 0, nodes: [] });
    const saved = await api("PUT", "/api/v1/site", { version: 0, nodes });
    expect(saved.statusCode, saved.body).toBe(200);
    expect(saved.json().version).toBe(1);
    const stale = await api("PUT", "/api/v1/site", { version: 0, nodes });
    expect(stale.statusCode).toBe(409);
    expect(stale.json()).toMatchObject({ code: "site-conflict", details: { version: 1 } });
    const invalid = await api("PUT", "/api/v1/site", {
      version: 1,
      nodes: [
        ...nodes,
        node("pv", "producer", "netz", { device: "fehlt", capability: "meter.power@1" }),
      ],
    });
    expect(invalid.statusCode).toBe(422);
    expect(invalid.json()).toMatchObject({
      code: "site-invalid",
      details: { issues: [{ node: "pv", field: "device", code: "device-unknown" }] },
    });
  });

  it("liefert site.live mit Werten aus dem Simulator und Hausverbrauch", async () => {
    const { api, core: c } = await adminCore();
    for (const [type, name] of [
      ["sim-grid", "Netz"],
      ["sim-pv", "PV"],
      ["sim-house", "Haus"],
    ])
      await api("POST", "/api/v1/devices", { addon: "simulator", type, name, config: {} });
    const nodes = [
      node("netz", "grid", null, { device: "netz", capability: "meter.power@1" }),
      node("pv", "producer", "netz", { device: "pv", capability: "meter.power@1" }),
    ];
    await api("PUT", "/api/v1/site", { version: 0, nodes });
    const events: SiteLive[] = [];
    const unsubscribe = c.ctx.events.subscribe("site.live", (p) => void events.push(p as SiteLive));
    await waitFor(() => {
      c.ctx.site.tick();
      return events.at(-1)?.nodes.every((n) => n.power !== null) ?? false;
    });
    unsubscribe();
    const live = events.at(-1)!;
    const grid = live.nodes.find((n) => n.id === "netz")!.power!;
    const pv = live.nodes.find((n) => n.id === "pv")!.power!;
    // Ohne Verbraucher und Batterie: Haus = Netz + PV
    expect(live.home).toBeCloseTo(grid + pv, 6);
  });

  it("speichert die Reihenfolge der Dashboard-Karten", async () => {
    const { api } = await adminCore();
    expect((await api("GET", "/api/v1/settings/dashboard")).json()).toEqual({ order: [] });
    const order = ["hello-worker/hello-worker-card"];
    expect((await api("PUT", "/api/v1/settings/dashboard", { order })).json()).toEqual({ order });
    expect((await api("GET", "/api/v1/settings/dashboard")).json()).toEqual({ order });
  });
});

describe("Views und statische Dateien", () => {
  it("zählt Capabilities der Knoten und anlagenweite aktiver Geräte (Tarif) für requires", () => {
    const device = (id: string, provides: string[], enabled = true) => ({ id, enabled, provides });
    const devices = [
      device("netz", ["meter.power@1"]),
      device("frei", ["switch@1"]),
      device("tarif", ["tariff.prices@1"]),
      device("prognose", ["forecast.pv@1"], false),
    ];
    expect(siteCapabilities([{ device: "netz" }, {}], devices)).toEqual([
      "meter.power@1",
      "tariff.prices@1",
    ]);
  });

  it("listet aktive Views und liefert ihre Module unveränderlich aus", async () => {
    const { api, install } = await adminCore();
    expect((await install(zipAddon(HELLO_DIST))).statusCode).toBe(201);
    expect((await api("GET", "/api/v1/views")).json().views).toEqual([]);
    await api("PUT", "/api/v1/addons/hello-worker/enabled", { enabled: true, confirm: true });
    const list = (await api("GET", "/api/v1/views")).json<ViewList>();
    expect(list.views.map((v) => [v.element, v.order, v.requires])).toEqual([
      ["hello-worker-missing", 500, ["tariff.prices@1"]],
      ["hello-worker-card", 900, []],
    ]);
    expect(list.settings["hello-worker"]).toMatchObject({ greeting: "Hallo" });
    expect(list.settings["hello-worker"]).not.toHaveProperty("token");
    const card = list.views.find((v) => v.element === "hello-worker-card")!;
    expect(card.module).toBe("/addons/hello-worker/1.0.0/views/card.js");
    const file = await api("GET", card.module);
    expect(file.statusCode).toBe(200);
    expect(file.headers["cache-control"]).toContain("immutable");
    expect(file.headers["content-type"]).toContain("text/javascript");
    expect(file.body).toContain("hello-worker-card");
    expect((await api("GET", "/addons/hello-worker/0.9.0/views/card.js")).statusCode).toBe(404);
    expect((await api("GET", "/addons/hello-worker/1.0.0/../voltgate-addon.json")).statusCode).toBe(
      404,
    );
  });

  it("liefert die Shell mit Import Map und die geteilten Module", async () => {
    const shellDir = mkdtempSync(join(tmpdir(), "voltgate-shell-"));
    writeFileSync(
      join(shellDir, "index.html"),
      "<html><head><title>v</title></head><body></body></html>",
    );
    const vendorDir = mkdtempSync(join(tmpdir(), "voltgate-vendor-"));
    mkdirSync(join(vendorDir, "lit"));
    writeFileSync(join(vendorDir, "lit/index.js"), "export const lit = 3;");
    const { api } = await adminCore({ shellDir, vendorDir });
    const index = await api("GET", "/");
    expect(index.headers["cache-control"]).toBe("no-cache");
    expect(index.body).toContain('<script type="importmap">');
    expect(index.body).toContain(`"lit":"/vendor/${VERSION}/lit/index.js"`);
    const lit = await api("GET", `/vendor/${VERSION}/lit/index.js`);
    expect(lit.statusCode).toBe(200);
    expect(lit.headers["cache-control"]).toContain("immutable");
    expect((await api("GET", "/vendor/0.0.0-alt/lit/index.js")).statusCode).toBe(404);
  });
});

describe("Import Map", () => {
  it("enthält geteilte Module und aktive Addons und steht vor allen Skripten", () => {
    const map = importMap([{ id: "view-site", version: "1.2.0" }], "0.5.0");
    expect(map.imports).toEqual({
      lit: "/vendor/0.5.0/lit/index.js",
      "lit/": "/vendor/0.5.0/lit/",
      "@voltgate/ui": "/vendor/0.5.0/voltgate-ui.js",
      "@voltgate/sdk/view": "/vendor/0.5.0/voltgate-sdk-view.js",
      "addon:view-site/": "/addons/view-site/1.2.0/",
    });
    const html = injectImportMap('<head><script type="module" src="/a.js"></script></head>', {
      imports: { x: "</script>" },
    });
    expect(html.indexOf("importmap")).toBeLessThan(html.indexOf("/a.js"));
    expect(html).not.toContain('"</script>"');
  });
});
