import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PLATFORM_API_VERSION } from "@voltgate/sdk/internal";
import { afterEach, describe, expect, it } from "vitest";
import { setupAdmin, startTestCore, type TestCore } from "../helpers.js";

let core: TestCore | undefined;

afterEach(async () => {
  await core?.stop();
  core = undefined;
});

/** Minimales View-Addon ohne Worker (nur Manifest und Texte) */
function writeViewAddon(dir: string, id: string): void {
  const root = join(dir, id);
  mkdirSync(join(root, "i18n"), { recursive: true });
  const manifest = {
    id,
    version: "1.0.0",
    license: "Apache-2.0",
    name: `${id}.name`,
    description: `${id}.description`,
    engines: { voltgate: `>=${PLATFORM_API_VERSION}` },
    categories: ["view"],
  };
  writeFileSync(join(root, "voltgate-addon.json"), JSON.stringify(manifest));
  const texts = JSON.stringify({ [`${id}.name`]: id, [`${id}.description`]: id });
  for (const lang of ["de", "en"]) writeFileSync(join(root, `i18n/${lang}.json`), texts);
}

/** Mitgelieferte Pflicht-Views und ein weiteres View-Addon, alle laut bundled.json inaktiv */
function bundledDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "voltgate-required-"));
  for (const id of ["view-overview", "view-history", "view-extra"]) writeViewAddon(dir, id);
  writeFileSync(join(dir, "bundled.json"), JSON.stringify({ enabled: [] }));
  return dir;
}

async function adminCore() {
  core = await startTestCore({ bundledAddonsDir: bundledDir() });
  const cookie = await setupAdmin(core);
  const headers = {
    cookie: `voltgate_session=${cookie}`,
    origin: "http://localhost:80",
    host: "localhost:80",
  };
  return { core, headers };
}

describe("Pflicht-Addons", () => {
  it("aktiviert Übersicht und Verlauf beim Start und meldet es im Log", async () => {
    const { core } = await adminCore();
    expect(core.ctx.addons.info("view-overview").enabled).toBe(true);
    expect(core.ctx.addons.info("view-history").enabled).toBe(true);
    expect(core.ctx.addons.info("view-extra").enabled).toBe(false);
    const warnings = core.logs.filter((line) => line.includes("required addon enabled"));
    expect(warnings).toHaveLength(2);
    expect(warnings[0]).toContain("level=warn");
  });

  it("kennzeichnet nur die beiden als required", async () => {
    const { core, headers } = await adminCore();
    const response = await core.app.inject({ url: "/api/v1/addons", headers });
    const required = Object.fromEntries(
      response.json().addons.map((a: { id: string; required: boolean }) => [a.id, a.required]),
    );
    expect(required).toEqual({
      "view-overview": true,
      "view-history": true,
      "view-extra": false,
    });
  });

  it("lehnt Deaktivieren und Entfernen mit 409 addon-required ab", async () => {
    const { core, headers } = await adminCore();
    const off = await core.app.inject({
      method: "PUT",
      url: "/api/v1/addons/view-overview/enabled",
      headers,
      payload: { enabled: false },
    });
    expect(off.statusCode).toBe(409);
    expect(off.json()).toMatchObject({ code: "addon-required", details: { id: "view-overview" } });
    const removed = await core.app.inject({
      method: "DELETE",
      url: "/api/v1/addons/view-history",
      headers,
    });
    expect(removed.statusCode).toBe(409);
    expect(removed.json().code).toBe("addon-required");
    expect(core.ctx.addons.info("view-history").enabled).toBe(true);
    const other = await core.app.inject({
      method: "PUT",
      url: "/api/v1/addons/view-extra/enabled",
      headers,
      payload: { enabled: true },
    });
    expect(other.statusCode).toBe(200);
  });

  it("verlangt für das Deaktivieren weiter die Stufe admin", async () => {
    const { core } = await adminCore();
    const response = await core.app.inject({
      method: "PUT",
      url: "/api/v1/addons/view-overview/enabled",
      headers: { origin: "http://localhost:80", host: "localhost:80" },
      payload: { enabled: false },
    });
    expect(response.statusCode).toBe(401);
  });
});
