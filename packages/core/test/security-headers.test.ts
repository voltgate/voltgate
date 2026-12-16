// Security-Header an jeder Antwort: Shell, geteilte Module, API, Fehler (ADR-023)
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { SECURITY_HEADERS } from "../src/server/plugins/security-headers.js";
import { VERSION } from "../src/version.js";
import { setupAdmin, startTestCore, type TestCore } from "./helpers.js";

let core: TestCore;
afterEach(async () => core?.stop());

function staticDirs() {
  const shellDir = mkdtempSync(join(tmpdir(), "voltgate-shell-"));
  writeFileSync(join(shellDir, "index.html"), "<html><head></head><body></body></html>");
  const vendorDir = mkdtempSync(join(tmpdir(), "voltgate-vendor-"));
  mkdirSync(join(vendorDir, "lit"));
  writeFileSync(join(vendorDir, "lit/index.js"), "export const lit = 3;");
  return { shellDir, vendorDir };
}

describe("Security-Header", () => {
  it("stehen an Shell, geteilten Modulen, API und 404", async () => {
    core = await startTestCore(staticDirs());
    const urls = [
      "/",
      `/vendor/${VERSION}/lit/index.js`,
      "/api/v1/system/health",
      "/api/v1/gibt-es-nicht",
      "/addons/fehlt/1.0.0/views/card.js",
    ];
    for (const url of urls) {
      const response = await core.app.inject({ url });
      expect(response.headers, url).toMatchObject(SECURITY_HEADERS);
    }
  });

  it("stehen auch an abgelehnten Anfragen", async () => {
    core = await startTestCore();
    const cookie = await setupAdmin(core);
    const response = await core.app.inject({
      method: "POST",
      url: "/api/v1/auth/logout",
      cookies: { voltgate_session: cookie },
      headers: { origin: "http://fremd.example" },
    });
    expect(response.statusCode).toBe(403);
    expect(response.headers).toMatchObject(SECURITY_HEADERS);
  });
});
