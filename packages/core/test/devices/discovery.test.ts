import type { DiscoveryList, MdnsService } from "@voltgate/sdk/schema";
import { cpSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { FileMdnsBrowser, splitType, type MdnsBrowser } from "../../src/devices/mdns.js";
import { CATALOG_PUB, FakeCatalog, catalogFetch, type FixtureRelease } from "../catalog/fixture.js";
import {
  FakeMdnsBrowser,
  HELLO_DIST,
  setupAdmin,
  startTestCore,
  userSession,
  waitFor,
  type TestCore,
} from "../helpers.js";

let core: TestCore | undefined;

afterEach(async () => {
  await core?.stop();
  core = undefined;
});

/** hello-worker als mitgeliefertes Addon (Discovery `_hello._tcp`), standardmäßig aktiv */
function bundledHello(enabled = true): string {
  const dir = mkdtempSync(join(tmpdir(), "voltgate-bundled-"));
  cpSync(HELLO_DIST, join(dir, "hello-worker"), { recursive: true });
  const bundled = { enabled: enabled ? ["hello-worker"] : [] };
  writeFileSync(join(dir, "bundled.json"), JSON.stringify(bundled));
  return dir;
}

function service(
  name: string,
  address: string,
  kind = "switch",
  type = "_hello._tcp",
): MdnsService {
  return {
    name,
    type,
    host: `${name}.local`,
    addresses: [address],
    port: 8080,
    txt: { kind },
  };
}

interface StartOptions {
  first?: boolean;
  /** hello-worker aktiv (Standard) oder inaktiv */
  enabled?: boolean;
  /** Offizieller Katalog */
  catalog?: FakeCatalog;
}

async function start(browser: MdnsBrowser, dataDir: string, options: StartOptions = {}) {
  const { first = true, enabled = true, catalog } = options;
  const bundledAddonsDir = bundledHello(enabled);
  const config = catalog ? { catalogUrl: catalog.url, catalogKey: CATALOG_PUB } : {};
  const platform = catalog ? { fetch: catalogFetch(catalog) } : undefined;
  core = await startTestCore(
    { bundledAddonsDir, ...config },
    {},
    { mdns: browser, dataDir, ...(platform ? { platform } : {}) },
  );
  const cookie = first ? await setupAdmin(core) : await login(core);
  const headers = {
    cookie: `voltgate_session=${cookie}`,
    origin: "http://localhost:80",
    host: "localhost:80",
  };
  const api = (method: "GET" | "POST" | "PUT", url: string, payload?: object) =>
    core!.app.inject({ method, url, headers, ...(payload ? { payload } : {}) });
  return api;
}

async function login(started: TestCore): Promise<string> {
  const response = await started.app.inject({
    method: "POST",
    url: "/api/v1/auth/login",
    payload: { login: "admin", password: "geheim123" },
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
    // … auch für Abonnenten (Banner über der Geräteliste)
    expect(events.at(-1)?.entries.map((e) => e.host)).toEqual(["10.0.0.6"]);

    const cellar = listed.entries[0];
    const ignored = await api("POST", `/api/v1/discovery/${cellar.id}/ignore`);
    expect(ignored.json<DiscoveryList>().entries).toEqual([]);
    expect((await api("POST", "/api/v1/discovery/unbekannt/ignore")).statusCode).toBe(404);

    await core!.stop();
    api = await start(browser, dataDir, { first: false });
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
    // Ohne Groß- und Kleinschreibung; der Treffer trägt den gesuchten Typ
    const upper = service("b", "10.0.0.2", "switch", "_go-e_go-eCharger._tcp");
    writeFileSync(path, JSON.stringify({ services: [upper] }));
    const [hit] = await browser.search(["_go-e_go-echarger._tcp"]);
    expect(hit).toMatchObject({ name: "b", type: "_go-e_go-echarger._tcp" });
    writeFileSync(path, JSON.stringify({ services: [{ name: "kaputt" }] }));
    await expect(browser.search(["_hello._tcp"])).rejects.toThrow(/mdns\.json/);
  });

  it("liefert die Liste nur Admins: User 403, ohne Anmeldung 401", async () => {
    const api = await start(new FakeMdnsBrowser(), mkdtempSync(join(tmpdir(), "voltgate-d-")));
    expect((await api("GET", "/api/v1/discovery")).statusCode).toBe(200);
    const jonas = userSession(core!);
    const asUser = await core!.app.inject({
      url: "/api/v1/discovery",
      cookies: { voltgate_session: jonas.cookie },
    });
    expect(asUser.statusCode).toBe(403);
    expect(asUser.json().code).toBe("forbidden");
    const anonymous = await core!.app.inject({ url: "/api/v1/discovery" });
    expect(anonymous.statusCode).toBe(401);
    expect(anonymous.json().code).toBe("unauthorized");
  }, 20_000);

  it("zerlegt Service-Typen für bonjour-service", () => {
    expect(splitType("_shelly._tcp")).toEqual({ type: "shelly", protocol: "tcp" });
    expect(splitType("_hap._udp")).toEqual({ type: "hap", protocol: "udp" });
  });
});

const PLUG: FixtureRelease = {
  id: "plug",
  version: "1.0.0",
  title: "Steckdose",
  devices: [{ type: "plug-switch", title: "Schaltsteckdose" }],
  discovery: { mdns: ["_plug._tcp"] },
};

function plugService(name: string, address: string): MdnsService {
  return service(name, address, "switch", "_plug._tcp");
}

function catalogWith(releases: FixtureRelease[]): FakeCatalog {
  const catalog = new FakeCatalog("http://catalog.test");
  catalog.publish(releases);
  return catalog;
}

type Api = Awaited<ReturnType<typeof start>>;

async function scan(api: Api): Promise<DiscoveryList> {
  return (await api("POST", "/api/v1/discovery/scan")).json<DiscoveryList>();
}

async function listed(api: Api): Promise<DiscoveryList> {
  return (await api("GET", "/api/v1/discovery")).json<DiscoveryList>();
}

/** mDNS-Suche, die beim ersten Aufruf wartet, bis `release()` gerufen wird; zählt die Suchen */
class GatedMdnsBrowser extends FakeMdnsBrowser {
  searches: string[][] = [];
  private open: () => void = () => {};
  private readonly gate = new Promise<void>((resolve) => (this.open = resolve));

  override async search(types: string[]): Promise<MdnsService[]> {
    this.searches.push(types);
    if (this.searches.length === 1) await this.gate;
    return super.search(types);
  }

  release(): void {
    this.open();
  }
}

describe("Discovery: Vorschläge", () => {
  const tmp = () => mkdtempSync(join(tmpdir(), "voltgate-discovery-"));

  it("schlägt ein Addon aus dem Katalog vor", async () => {
    const browser = new FakeMdnsBrowser();
    browser.services = [plugService("flur", "10.0.0.20")];
    const api = await start(browser, tmp(), { catalog: catalogWith([PLUG]) });
    await core!.ctx.marketplace.refresh();
    const list = await scan(api);
    expect(list.entries).toEqual([]);
    expect(list.suggestions).toEqual([
      expect.objectContaining({
        ...{ addon: "plug", action: "install", catalog: "voltgate", tier: "official" },
        service: { type: "_plug._tcp", name: "flur", host: "flur.local", addresses: ["10.0.0.20"] },
      }),
    ]);
    expect(list.suggestions[0].texts.de?.name).toBe("Steckdose");
  }, 20_000);

  it("schlägt ein Addon mit Typ unter extraMdns vor, ohne Groß- und Kleinschreibung", async () => {
    const browser = new GatedMdnsBrowser();
    browser.release();
    browser.services = [service("wallbox", "10.0.0.30", "switch", "_hello_extra._tcp")];
    const extra = { ...PLUG, id: "extra", discovery: { mdns: ["_Hello_Extra._tcp"] } };
    const catalog = catalogWith([extra, PLUG]);
    const api = await start(browser, tmp(), { catalog });
    await core!.ctx.marketplace.refresh();
    const offer = core!.ctx.marketplace.discoveryOffers().find((o) => o.addon === "extra");
    expect(offer?.mdns).toEqual(["_hello_extra._tcp"]);
    const list = await scan(api);
    expect(browser.searches.at(-1)).toContain("_hello_extra._tcp");
    expect(browser.searches.at(-1)).toContain("_plug._tcp");
    expect(list.suggestions).toEqual([
      expect.objectContaining({
        ...{ addon: "extra", action: "install" },
        service: expect.objectContaining({ type: "_hello_extra._tcp", name: "wallbox" }),
      }),
    ]);
  }, 20_000);

  it("schlägt ein installiertes, inaktives Addon zum Aktivieren vor und sucht danach selbst", async () => {
    const browser = new FakeMdnsBrowser();
    browser.services = [service("kueche", "10.0.0.5")];
    const api = await start(browser, tmp(), { enabled: false });
    const list = await scan(api);
    expect(list.entries).toEqual([]);
    expect(list.suggestions).toEqual([
      expect.objectContaining({ addon: "hello-worker", action: "enable", catalog: null }),
    ]);
    const body = { enabled: true, confirm: true };
    const enabled = await api("PUT", "/api/v1/addons/hello-worker/enabled", body);
    expect(enabled.statusCode, enabled.body).toBe(200);
    await waitFor(async () => (await listed(api)).entries.length === 1, 10_000);
    const after = await listed(api);
    expect(after.suggestions).toEqual([]);
    expect(after.entries[0]).toMatchObject({
      ...{ addon: "hello-worker", host: "10.0.0.5" },
      service: { type: "_hello._tcp", name: "kueche" },
    });
    expect(core!.logs.join("\n")).toMatch(/discovery rescan.*reason=addons/);
  }, 20_000);

  it("schlägt nichts vor, wenn ein laufendes Addon den Service-Typ bedient", async () => {
    const browser = new FakeMdnsBrowser();
    browser.services = [service("kueche", "10.0.0.5")];
    const other = { ...PLUG, id: "hello-two", discovery: { mdns: ["_hello._tcp"] } };
    const api = await start(browser, tmp(), { catalog: catalogWith([other]) });
    await core!.ctx.marketplace.refresh();
    const list = await scan(api);
    expect(list.suggestions).toEqual([]);
    expect(list.entries.map((e) => e.addon)).toEqual(["hello-worker"]);
  }, 20_000);

  it("schlägt zwei Addons für denselben Service-Typ getrennt vor", async () => {
    const browser = new FakeMdnsBrowser();
    browser.services = [plugService("flur", "10.0.0.20")];
    const catalog = catalogWith([PLUG, { ...PLUG, id: "plug-two", devices: [{ type: "two" }] }]);
    const api = await start(browser, tmp(), { catalog });
    await core!.ctx.marketplace.refresh();
    const list = await scan(api);
    expect(list.suggestions.map((s) => s.addon).sort()).toEqual(["plug", "plug-two"]);
    expect(new Set(list.suggestions.map((s) => s.id)).size).toBe(2);
  }, 20_000);

  it("blendet Vorschläge für angelegte Geräte aus (Adressen des Dienstes)", async () => {
    const browser = new FakeMdnsBrowser();
    browser.services = [plugService("flur", "10.0.0.20")];
    const api = await start(browser, tmp(), { catalog: catalogWith([PLUG]) });
    await core!.ctx.marketplace.refresh();
    expect((await scan(api)).suggestions).toHaveLength(1);
    const device = { addon: "hello-worker", type: "hello-switch", name: "Flur" };
    const created = await api("POST", "/api/v1/devices", {
      ...device,
      config: { host: "10.0.0.20" },
    });
    expect(created.statusCode, created.body).toBe(201);
    expect((await listed(api)).suggestions).toEqual([]);
  }, 20_000);

  it("merkt sich ignorierte Vorschläge über einen Neustart", async () => {
    const browser = new FakeMdnsBrowser();
    browser.services = [plugService("flur", "10.0.0.20")];
    const dataDir = tmp();
    const catalog = catalogWith([PLUG]);
    let api = await start(browser, dataDir, { catalog });
    await core!.ctx.marketplace.refresh();
    const [suggestion] = (await scan(api)).suggestions;
    const ignored = await api("POST", `/api/v1/discovery/${suggestion.id}/ignore`);
    expect(ignored.json<DiscoveryList>().suggestions).toEqual([]);

    await core!.stop();
    api = await start(browser, dataDir, { first: false, catalog });
    await core!.ctx.marketplace.refresh();
    expect((await scan(api)).suggestions).toEqual([]);
    browser.services.push(plugService("bad", "10.0.0.21"));
    expect((await scan(api)).suggestions.map((s) => s.service.name)).toEqual(["bad"]);
  }, 20_000);

  it("sucht nach einer laufenden Suche erneut, wenn währenddessen ein Addon startet", async () => {
    const browser = new GatedMdnsBrowser();
    browser.services = [service("kueche", "10.0.0.5")];
    const api = await start(browser, tmp(), { enabled: false });
    await waitFor(() => browser.searches.length === 1);
    expect((await listed(api)).scanning).toBe(true);
    const body = { enabled: true, confirm: true };
    expect((await api("PUT", "/api/v1/addons/hello-worker/enabled", body)).statusCode).toBe(200);
    await waitFor(() => core!.ctx.addons.host.status("hello-worker")?.state === "running");
    browser.release();
    await waitFor(async () => (await listed(api)).entries.length === 1, 10_000);
    expect(browser.searches).toHaveLength(2);
    expect((await listed(api)).suggestions).toEqual([]);
  }, 20_000);

  it("sucht neu, wenn die Kataloge nach dem Start neue Typen anbieten", async () => {
    const browser = new FakeMdnsBrowser();
    browser.services = [plugService("flur", "10.0.0.20")];
    const catalog = catalogWith([]);
    const api = await start(browser, tmp(), { catalog });
    await core!.ctx.marketplace.refresh();
    expect((await listed(api)).suggestions).toEqual([]);
    catalog.publish([PLUG]);
    await core!.ctx.marketplace.refresh();
    await waitFor(async () => (await listed(api)).suggestions.length === 1);
    expect(core!.logs.join("\n")).toMatch(/discovery rescan.*reason=catalog/);
  }, 20_000);
});
