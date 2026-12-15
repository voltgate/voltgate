import type { DiscoveryList, MdnsService } from "@voltgate/sdk/schema";
import { cpSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { FileMdnsBrowser, splitType } from "../../src/devices/mdns.js";
import {
  FakeMdnsBrowser,
  HELLO_DIST,
  setupAdmin,
  startTestCore,
  type TestCore,
} from "../helpers.js";

let core: TestCore | undefined;

afterEach(async () => {
  await core?.stop();
  core = undefined;
});

/** hello-worker als mitgeliefertes, aktives Addon (Discovery `_hello._tcp`) */
function bundledHello(): string {
  const dir = mkdtempSync(join(tmpdir(), "voltgate-bundled-"));
  cpSync(HELLO_DIST, join(dir, "hello-worker"), { recursive: true });
  writeFileSync(join(dir, "bundled.json"), JSON.stringify({ enabled: ["hello-worker"] }));
  return dir;
}

function service(name: string, address: string, kind = "switch"): MdnsService {
  return {
    name,
    type: "_hello._tcp",
    host: `${name}.local`,
    addresses: [address],
    port: 8080,
    txt: { kind },
  };
}

async function start(browser: FakeMdnsBrowser, dataDir: string, first = true) {
  const bundledAddonsDir = bundledHello();
  core = await startTestCore({ bundledAddonsDir }, {}, { mdns: browser, dataDir });
  const cookie = first ? await setupAdmin(core) : await login(core);
  const headers = {
    cookie: `voltgate_session=${cookie}`,
    origin: "http://localhost:80",
    host: "localhost:80",
  };
  const api = (method: "GET" | "POST", url: string, payload?: object) =>
    core!.app.inject({ method, url, headers, ...(payload ? { payload } : {}) });
  return api;
}

async function login(started: TestCore): Promise<string> {
  const response = await started.app.inject({
    method: "POST",
    url: "/api/v1/auth/login",
    payload: { password: "geheim123" },
    headers: { origin: "http://localhost:80", host: "localhost:80" },
  });
  const cookie = response.cookies.find((c) => c.name === "voltgate_session");
  if (!cookie) throw new Error(`Login fehlgeschlagen: ${response.body}`);
  return cookie.value;
}

describe("Discovery", () => {
  it("findet Geräte, filtert bekannte und merkt sich „Ignorieren“ über einen Neustart", async () => {
    const browser = new FakeMdnsBrowser();
    browser.services = [
      service("kueche", "10.0.0.5"),
      service("keller", "10.0.0.6"),
      service("drucker", "10.0.0.7", "printer"),
    ];
    const dataDir = mkdtempSync(join(tmpdir(), "voltgate-discovery-"));
    let api = await start(browser, dataDir);
    const events: DiscoveryList[] = [];
    core!.ctx.events.subscribe("discovery", (payload) => events.push(payload as DiscoveryList));

    const scanned = (await api("POST", "/api/v1/discovery/scan")).json<DiscoveryList>();
    expect(scanned.scanning).toBe(false);
    expect(scanned.lastScan).not.toBeNull();
    expect(scanned.entries.map((e) => e.host).sort()).toEqual(["10.0.0.5", "10.0.0.6"]);
    const kitchen = scanned.entries.find((e) => e.host === "10.0.0.5")!;
    expect(kitchen).toMatchObject({
      addon: "hello-worker",
      type: "hello-switch",
      name: "kueche",
      config: { host: "10.0.0.5" },
      details: { port: 8080 },
    });
    expect(events.at(-1)?.entries).toHaveLength(2);

    // Angelegtes Gerät mit gleichem Host verschwindet aus der Inbox
    const created = await api("POST", "/api/v1/devices", {
      addon: "hello-worker",
      type: "hello-switch",
      name: "Küche",
      config: kitchen.config,
    });
    expect(created.statusCode, created.body).toBe(201);
    const listed = (await api("GET", "/api/v1/discovery")).json<DiscoveryList>();
    expect(listed.entries.map((e) => e.host)).toEqual(["10.0.0.6"]);

    const cellar = listed.entries[0];
    const ignored = await api("POST", `/api/v1/discovery/${cellar.id}/ignore`);
    expect(ignored.json<DiscoveryList>().entries).toEqual([]);
    expect((await api("POST", "/api/v1/discovery/unbekannt/ignore")).statusCode).toBe(404);

    await core!.stop();
    api = await start(browser, dataDir, false);
    const again = (await api("POST", "/api/v1/discovery/scan")).json<DiscoveryList>();
    expect(again.entries).toEqual([]);
    // Ein neues Gerät erscheint weiterhin
    browser.services.push(service("garage", "10.0.0.8"));
    const more = (await api("POST", "/api/v1/discovery/scan")).json<DiscoveryList>();
    expect(more.entries.map((e) => e.host)).toEqual(["10.0.0.8"]);
  }, 20_000);

  it("liest Treffer für E2E-Tests aus einer Datei", async () => {
    const path = join(mkdtempSync(join(tmpdir(), "voltgate-mdns-")), "mdns.json");
    writeFileSync(path, JSON.stringify({ services: [service("a", "10.0.0.1")] }));
    const browser = new FileMdnsBrowser(path);
    expect(await browser.search(["_hello._tcp"])).toHaveLength(1);
    expect(await browser.search(["_shelly._tcp"])).toEqual([]);
    writeFileSync(path, JSON.stringify({ services: [{ name: "kaputt" }] }));
    await expect(browser.search(["_hello._tcp"])).rejects.toThrow(/mdns\.json/);
  });

  it("zerlegt Service-Typen für bonjour-service", () => {
    expect(splitType("_shelly._tcp")).toEqual({ type: "shelly", protocol: "tcp" });
    expect(splitType("_hap._udp")).toEqual({ type: "hap", protocol: "udp" });
  });
});
