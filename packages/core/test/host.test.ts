// Erlaubte Hostnamen (DNS-Rebinding, → ADR-020): Shell, geteilte Module, API, Setup und WebSocket
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { hostname, tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import WebSocket from "ws";
import { hostnameOf, isLocalHost } from "../src/server/plugins/host.js";
import { SECURITY_HEADERS } from "../src/server/plugins/security-headers.js";
import { VERSION } from "../src/version.js";
import { setupAdmin, startTestCore, userSession, type TestCore } from "./helpers.js";

let core: TestCore | undefined;
afterEach(async () => {
  await core?.stop();
  core = undefined;
});

const local = (header: string | undefined) => {
  const name = hostnameOf(header);
  return name !== null && isLocalHost(name);
};

function staticDirs() {
  const shellDir = mkdtempSync(join(tmpdir(), "voltgate-shell-"));
  writeFileSync(join(shellDir, "index.html"), "<html><head></head><body></body></html>");
  const vendorDir = mkdtempSync(join(tmpdir(), "voltgate-vendor-"));
  mkdirSync(join(vendorDir, "lit"));
  writeFileSync(join(vendorDir, "lit/index.js"), "export const lit = 3;");
  return { shellDir, vendorDir };
}

const EVIL = { host: "evil.example" };

describe("hostnameOf und isLocalHost", () => {
  it("erlaubt IP-Adressen und LAN-Namen", () => {
    for (const header of [
      ...["192.168.1.5:8080", "192.168.1.5", "[fe80::1]:80", "[::1]", "localhost", "voltgate"],
      ...["localhost:7090", "VOLTGATE.local.", "pi.fritz.box", "voltgate.lan", "pi.home.arpa"],
      ...["pi.internal", "pi.localdomain:80"],
    ])
      expect(local(header), header).toBe(true);
  });

  it("lehnt fremde Namen, ungültige und fehlende Header ab", () => {
    for (const header of [
      ...["evil.example", "voltgate.local.evil.example", "192.168.1.5.evil.example"],
      ...["a@localhost", "localhost/x", "localhost:80:80", "[evil]:80", "[localhost]", "::1"],
      ...["a..local", ".local", "evillocal.example", "fritz.box.evil.example", "", undefined],
      ...["x".repeat(300), "sub.voltgate.example.org"],
    ])
      expect(local(header), String(header)).toBe(false);
  });
});

describe("Host-Prüfung am Server", () => {
  it("421 für Shell, Module, API, 404 und Setup, jeweils mit Security-Headern", async () => {
    core = await startTestCore(staticDirs());
    const urls = ["/", `/vendor/${VERSION}/lit/index.js`, "/api/v1/system/info", "/gibt-es-nicht"];
    for (const url of urls) {
      expect((await core.app.inject({ url })).statusCode, url).not.toBe(421);
      const response = await core.app.inject({ url, headers: EVIL });
      expect(response.statusCode, url).toBe(421);
      expect(response.json()).toMatchObject({
        code: "host-not-allowed",
        details: { host: "evil.example" },
      });
      expect(response.headers, url).toMatchObject(SECURITY_HEADERS);
    }
    const setup = await core.app.inject({
      ...{ method: "POST", url: "/api/v1/auth/setup" },
      headers: { ...EVIL, origin: "http://evil.example" },
      payload: { name: "Eve", login: "eve", password: "geheim123" },
    });
    expect(setup.statusCode).toBe(421);
    expect(setup.headers).toMatchObject(SECURITY_HEADERS);
    expect(core.ctx.auth.setupRequired()).toBe(true);
  });

  it("dem Browser als reinen Text in seiner Sprache, nie als HTML", async () => {
    core = await startTestCore(staticDirs());
    const accept = "text/html,application/xhtml+xml";
    const page = (language: string, host = "evil.example") =>
      core!.app.inject({ url: "/", headers: { host, accept, "accept-language": language } });
    const german = await page("de-DE,de;q=0.9");
    expect(german.statusCode).toBe(421);
    expect(german.headers["content-type"]).toBe("text/plain; charset=utf-8");
    expect(german.body).toMatch(/^voltgate ist unter evil\.example nicht freigegeben\./);
    expect((await page("fr")).body).toMatch(/^voltgate is not enabled for evil\.example\./);
    // Ein ungültiger Header steht nicht in der Antwort
    expect((await page("de", "<b>x</b>")).body).not.toContain("<b>");
  });

  it("allowedHosts und der Hostname des Systems sind erlaubt", async () => {
    core = await startTestCore({ allowedHosts: ["Voltgate.Example.org"] });
    for (const host of ["voltgate.example.org:443", hostname()]) {
      const response = await core.app.inject({ url: "/api/v1/system/info", headers: { host } });
      expect(response.statusCode, host).toBe(200);
    }
  });

  it("eigene Domain aus den Einstellungen gilt sofort, nur genau dieser Name", async () => {
    core = await startTestCore({ allowedHosts: ["config.example.org"] });
    const cookie = await setupAdmin(core);
    const url = "/api/v1/settings/security";
    const save = (allowedHosts: string[], host = "localhost", session = cookie) =>
      core!.app.inject({
        ...{ method: "PUT", url, payload: { allowedHosts } },
        headers: { host, origin: `http://${host}`, cookie: `voltgate_session=${session}` },
      });
    const status = async (host: string) =>
      (await core!.app.inject({ url: "/api/v1/system/info", headers: { host } })).statusCode;
    const domain = "voltgate.example.org";
    expect(await status(domain)).toBe(421);
    // Eine nicht erlaubte Domain schaltet sich auch mit Admin-Sitzung nicht selbst frei
    expect((await save([domain], domain)).statusCode).toBe(421);
    expect((await save([domain], "localhost", userSession(core).cookie)).statusCode).toBe(403);
    expect(await status(domain)).toBe(421);

    const saved = await save(["Voltgate.Example.org", domain]);
    expect(saved.json()).toEqual({
      ...{ publicRead: true, allowedHosts: [domain], configHosts: ["config.example.org"] },
    });
    expect(await status(`${domain}:443`)).toBe(200);
    expect(await status(`sub.${domain}`)).toBe(421);
    expect(await status("config.example.org")).toBe(200);
    expect(core.logs.filter((line) => line.includes("settings changed")).join()).not.toMatch(
      /example/,
    );
    for (const wrong of ["https://a.example", "a.example:80", "a.example/x", "*.example", ""])
      expect((await save([wrong])).statusCode, wrong).toBe(400);
    expect((await save([])).statusCode).toBe(200);
    expect(await status(domain)).toBe(421);
    expect(await status("config.example.org")).toBe(200);
  });

  it("Backup: Domains sind enthalten und gelten nach dem Import sofort; Ungültiges zählt nicht", async () => {
    core = await startTestCore();
    await setupAdmin(core);
    const { hosts, backup } = core.ctx;
    hosts.save(["voltgate.example.org"]);
    const exported = backup.exportConfig();
    hosts.save([]);
    backup.importConfig(exported, false);
    expect(hosts.has("voltgate.example.org")).toBe(true);
    const broken = (value: unknown) => {
      const settings = { ...exported.settings, "security.allowedHosts": value };
      backup.importConfig({ ...exported, settings }, false);
      return hosts.list();
    };
    expect(broken(["ok.example", "https://x", 5, null])).toEqual(["ok.example"]);
    expect(broken("voltgate.example.org")).toEqual([]);
  });

  it("lehnt das WebSocket-Upgrade ab", async () => {
    core = await startTestCore();
    const address = await core.app.listen({ host: "127.0.0.1", port: 0 });
    const status = (host?: string) =>
      new Promise<number>((resolve) => {
        const url = `${address.replace("http", "ws")}/api/v1/ws`;
        const socket = new WebSocket(url, host ? { headers: { host } } : {});
        socket.on("unexpected-response", (_request, response) => {
          resolve(response.statusCode ?? 0);
          socket.terminate();
        });
        socket.on("error", () => undefined);
        socket.on("open", () => {
          resolve(101);
          socket.terminate();
        });
      });
    expect(await status("evil.example")).toBe(421);
    // Vor dem Setup gibt es kein Lesen ohne Anmeldung: der erlaubte Host kommt bis zur Stufe
    expect(await status()).toBe(401);
  });

  it("loggt jeden Namen einmal und höchstens 50", async () => {
    core = await startTestCore();
    const names = Array.from({ length: 60 }, (_, i) => `evil${i}.example`);
    for (const host of [...names, ...names])
      await core.app.inject({ url: "/api/v1/system/info", headers: { host } });
    const lines = core.logs.filter((line) => line.includes("host rejected"));
    expect(lines).toHaveLength(50);
    expect(lines[0]).toMatch(/level=warn msg="host rejected" host=evil0\.example$/);
  });
});
