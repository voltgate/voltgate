// Marketplace über die API: Kataloge, Installation samt Abhängigkeiten, alles oder nichts,
// Updates und Kanäle, fremde Kataloge, Sprachpakete
import type { MarketplaceCatalogError } from "@voltgate/sdk/schema";
import { afterEach, describe, expect, it } from "vitest";
import { readAddonZip } from "../../src/addons/package.js";
import { setupAdmin, startTestCore, type TestCore } from "../helpers.js";
import {
  addonZip,
  CATALOG_PUB,
  FakeCatalog,
  OTHER_KEY,
  OTHER_PUB,
  catalogFetch,
  type FixtureRelease,
} from "./fixture.js";

let core: TestCore | undefined;

afterEach(async () => {
  await core?.stop();
  core = undefined;
});

const APP: FixtureRelease = { id: "app", version: "1.0.0", dependencies: { lib: "^1.0.0" } };
const LIB: FixtureRelease = { id: "lib", version: "1.0.0", title: "Bibliothek" };

async function marketplaceCore(releases: FixtureRelease[], withKey = true) {
  const catalog = new FakeCatalog("http://catalog.test");
  const third = new FakeCatalog("http://third.test", OTHER_KEY);
  catalog.publish(releases);
  const fetch = catalogFetch(catalog, third);
  const config = { catalogUrl: catalog.url, ...(withKey ? { catalogKey: CATALOG_PUB } : {}) };
  core = await startTestCore(config, {}, { platform: { fetch } });
  const cookie = await setupAdmin(core);
  const headers = {
    cookie: `voltgate_session=${cookie}`,
    origin: "http://localhost:80",
    host: "localhost:80",
  };
  const call = async (method: "GET" | "POST" | "PUT" | "DELETE", url: string, payload?: object) => {
    const res = await core!.app.inject({ method, url, headers, payload });
    return { status: res.statusCode, body: res.json() };
  };
  return { catalog, third, call, fetch };
}

/** Status-Fehler eines abgelehnten Index: Code für den Text, englische Ursache in `message` */
const REJECTED = {
  code: "catalog-invalid",
  message: expect.stringContaining("signature does not match the file"),
  details: expect.objectContaining({ reason: expect.any(String) }),
};

type Ctx = Awaited<ReturnType<typeof marketplaceCore>>;

async function addon({ call }: Ctx, id: string) {
  return (await call("GET", `/api/v1/addons/${id}`)).body;
}

describe("Marketplace-API", () => {
  it("installiert ein Addon samt Abhängigkeit und aktiviert beide", async () => {
    const ctx = await marketplaceCore([APP, LIB]);
    const list = await ctx.call("GET", "/api/v1/marketplace?q=app");
    expect(list.body.entries.map((e: { id: string; status: string }) => [e.id, e.status])).toEqual([
      ["app", "available"],
    ]);
    const plan = await ctx.call("POST", "/api/v1/marketplace/plan", { id: "app" });
    expect(plan.body.steps.map((s: { id: string }) => s.id)).toEqual(["lib", "app"]);
    const res = await ctx.call("POST", "/api/v1/marketplace/install", { id: "app" });
    expect(res.status).toBe(200);
    for (const id of ["lib", "app"]) {
      expect(await addon(ctx, id)).toMatchObject({
        ...{ enabled: true, source: "catalog", tier: "official", channel: "stable" },
        update: null,
      });
    }
  });

  it("installiert nichts, wenn das zweite Paket die Prüfsumme verfehlt", async () => {
    const ctx = await marketplaceCore([APP, LIB]);
    ctx.catalog.files.set(ctx.catalog.zipUrl(APP), new Uint8Array([1, 2, 3]));
    const res = await ctx.call("POST", "/api/v1/marketplace/install", { id: "app" });
    expect(res).toMatchObject({ status: 502, body: { code: "checksum-mismatch" } });
    const addons = (await ctx.call("GET", "/api/v1/addons")).body.addons as { id: string }[];
    expect(addons.map((a) => a.id)).not.toContain("lib");
  });

  it("zeigt Updates, aktualisiert und wechselt auf beta", async () => {
    const ctx = await marketplaceCore([APP, LIB]);
    await ctx.call("POST", "/api/v1/marketplace/install", { id: "app" });
    const beta = { ...APP, version: "1.2.0-beta.1", channel: "beta" as const };
    ctx.catalog.publish([APP, { ...APP, version: "1.1.0" }, beta, LIB]);
    await ctx.call("POST", "/api/v1/catalogs/refresh");
    expect(await addon(ctx, "app")).toMatchObject({ version: "1.0.0", update: "1.1.0" });
    const update = await ctx.call("POST", "/api/v1/addons/app/update", {});
    expect(update.status).toBe(200);
    expect(await addon(ctx, "app")).toMatchObject({
      version: "1.1.0",
      enabled: true,
      update: null,
    });
    await ctx.call("PUT", "/api/v1/addons/app/channel", { channel: "beta" });
    expect(await addon(ctx, "app")).toMatchObject({ channel: "beta", update: "1.2.0-beta.1" });
    await ctx.call("POST", "/api/v1/addons/app/update", {});
    expect(await addon(ctx, "app")).toMatchObject({ version: "1.2.0-beta.1", channel: "beta" });
  });

  it("liefert Release-Hinweise zum Update und isNew aus added", async () => {
    // Uhr der Tests: 2026-01-01; der Index entsteht am 2026-12-15, Bezug ist also die Uhr
    const fresh = { ...LIB, added: "2025-12-20" };
    const ctx = await marketplaceCore([
      APP,
      fresh,
      { id: "old", version: "1.0.0", added: "2025-11-01" },
    ]);
    const entries = (await ctx.call("GET", "/api/v1/marketplace")).body.entries as {
      id: string;
      isNew: boolean;
    }[];
    expect(Object.fromEntries(entries.map((e) => [e.id, e.isNew]))).toEqual({
      ...{ app: false, lib: true, old: false },
    });
    await ctx.call("POST", "/api/v1/marketplace/install", { id: "app" });
    expect(await addon(ctx, "app")).toMatchObject({ update: null, updateNotes: null });
    const next = { ...APP, version: "1.1.0", published: "2026-12-18", notes: "- Schneller" };
    ctx.catalog.publish([APP, next, fresh]);
    await ctx.call("POST", "/api/v1/catalogs/refresh");
    expect(await addon(ctx, "app")).toMatchObject({ update: "1.1.0", updateNotes: "- Schneller" });
    const list = (await ctx.call("GET", "/api/v1/addons")).body.addons as { id: string }[];
    expect(list.find((a) => a.id === "app")).toMatchObject({ updateNotes: "- Schneller" });
  });

  it("zeigt location aus extraPermissions und bricht ab, wenn der Auszug sie verschweigt", async () => {
    const weather: FixtureRelease = {
      ...{ id: "weather", version: "1.0.0", permissions: { location: "read" } },
    };
    const ctx = await marketplaceCore([weather]);
    const list = await ctx.call("GET", "/api/v1/marketplace");
    expect(list.body.entries[0].permissions).toEqual({ location: "read" });
    ctx.catalog.publish([{ ...weather, excerpt: { extraPermissions: {} } }]);
    await ctx.call("POST", "/api/v1/catalogs/refresh");
    const res = await ctx.call("POST", "/api/v1/marketplace/install", { id: "weather" });
    expect(res).toMatchObject({ status: 502, body: { code: "package-mismatch" } });
    const addons = (await ctx.call("GET", "/api/v1/addons")).body.addons as { id: string }[];
    expect(addons.map((a) => a.id)).not.toContain("weather");
  });

  it("bietet einem früher mitgelieferten Addon das Update aus dem Katalog an", async () => {
    const old: FixtureRelease = { id: "forecast", version: "1.0.0" };
    const ctx = await marketplaceCore([
      { ...old, version: "1.1.0", permissions: { location: "read" } },
    ]);
    await core!.ctx.addons.install(readAddonZip(addonZip(old)), {
      ...{ source: "bundled", tier: "official", enabled: true },
    });
    await ctx.call("POST", "/api/v1/catalogs/refresh");
    expect(await addon(ctx, "forecast")).toMatchObject({ source: "bundled", update: "1.1.0" });
    expect((await ctx.call("POST", "/api/v1/addons/forecast/update", {})).status).toBe(200);
    expect(await addon(ctx, "forecast")).toMatchObject({
      ...{ version: "1.1.0", source: "catalog", enabled: true, update: null },
      permissions: { location: "read" },
    });
  });

  it("verweigert ein Downgrade über den Katalog", async () => {
    const ctx = await marketplaceCore([{ id: "lib", version: "1.1.0" }]);
    await ctx.call("POST", "/api/v1/marketplace/install", { id: "lib" });
    ctx.catalog.publish([LIB]);
    await ctx.call("POST", "/api/v1/catalogs/refresh");
    const res = await ctx.call("POST", "/api/v1/marketplace/install", { id: "lib" });
    expect(res).toMatchObject({ status: 409, body: { code: "downgrade" } });
    const list = await ctx.call("GET", "/api/v1/marketplace");
    expect(list.body.entries[0]).toMatchObject({ status: "newer-installed" });
  });

  it("zeigt einen manipulierten Index als Fehler am Katalog", async () => {
    const ctx = await marketplaceCore([LIB]);
    ctx.catalog.tamper();
    const res = await ctx.call("POST", "/api/v1/catalogs/refresh");
    expect(res.body.catalogs[0]).toMatchObject({ id: "voltgate", state: "error", entries: 0 });
    expect(res.body.catalogs[0].error).toEqual(REJECTED);
    expect((await ctx.call("GET", "/api/v1/marketplace")).body.entries).toEqual([]);
  });

  it("fügt einen fremden Katalog nur mit Bestätigung und passendem Key hinzu", async () => {
    const ctx = await marketplaceCore([LIB]);
    ctx.third.publish([{ id: "extra", version: "0.1.0", tier: "official" }]);
    const body = { url: ctx.third.url, publicKey: OTHER_PUB };
    expect((await ctx.call("POST", "/api/v1/catalogs", body)).body.code).toBe("confirm-required");
    const wrongKey = { ...body, publicKey: CATALOG_PUB, confirm: true };
    const rejected = await ctx.call("POST", "/api/v1/catalogs", wrongKey);
    expect(rejected).toMatchObject({ status: 502, body: { code: "catalog-invalid" } });
    const badKey = await ctx.call("POST", "/api/v1/catalogs", {
      ...body,
      publicKey: "x",
      confirm: true,
    });
    expect(badKey.body.code).toBe("catalog-key-invalid");
    const added = await ctx.call("POST", "/api/v1/catalogs", { ...body, confirm: true });
    expect(added).toMatchObject({
      status: 201,
      body: { id: "third-test", tier: "third-party", state: "ok" },
    });
    const list = await ctx.call("GET", "/api/v1/marketplace?q=extra");
    expect(list.body.entries[0]).toMatchObject({ catalog: "third-test", tier: "third-party" });
    const install = await ctx.call("POST", "/api/v1/marketplace/install", { id: "extra" });
    expect(install.body.code).toBe("confirm-required");
    await ctx.call("POST", "/api/v1/marketplace/install", { id: "extra", confirm: true });
    expect(await addon(ctx, "extra")).toMatchObject({ tier: "third-party", enabled: true });
    expect((await ctx.call("DELETE", "/api/v1/catalogs/voltgate")).body.code).toBe(
      "catalog-official",
    );
    expect((await ctx.call("DELETE", "/api/v1/catalogs/third-test")).status).toBe(200);
  });

  it("trägt einen nicht erreichbaren Katalog nicht ein und nennt den Abruf als Grund", async () => {
    const ctx = await marketplaceCore([LIB]);
    const body = { url: ctx.third.url, publicKey: OTHER_PUB, confirm: true };
    const added = await ctx.call("POST", "/api/v1/catalogs", body);
    expect(added).toMatchObject({
      status: 502,
      body: { code: "download-failed", details: { status: 404 } },
    });
    const { catalogs } = (await ctx.call("GET", "/api/v1/catalogs")).body;
    expect(catalogs.map((c: { id: string }) => c.id)).toEqual(["voltgate"]);
  });

  it("Sprachpaket ergänzt fehlende Texte, ersetzt aber keine eigenen", async () => {
    const pack: FixtureRelease = {
      ...{ id: "locale-fr", version: "1.0.0", categories: ["locale"], locales: ["fr", "de"] },
      files: {
        "i18n/fr/core.json": { error: { validation: "Saisie invalide." } },
        "i18n/de/core.json": { error: { validation: "Überschrieben?", extra: "Nur im Paket" } },
        "i18n/fr/lib.json": { name: "lib FR" },
      },
    };
    const ctx = await marketplaceCore([LIB, pack]);
    await ctx.call("POST", "/api/v1/marketplace/install", { id: "lib" });
    await ctx.call("POST", "/api/v1/marketplace/install", { id: "locale-fr" });
    expect((await ctx.call("GET", "/api/v1/i18n")).body.locales).toContain("fr");
    const fr = (await ctx.call("GET", "/api/v1/i18n/fr")).body;
    expect(fr).toMatchObject({ "core.error.validation": "Saisie invalide.", "lib.name": "lib FR" });
    const de = (await ctx.call("GET", "/api/v1/i18n/de")).body;
    expect(de["core.error.validation"]).toBe("Ungültige Eingabe.");
    expect(de["core.error.extra"]).toBe("Nur im Paket");
    expect(de["lib.name"]).toBe("Bibliothek");
  });
});

const SWITCH: FixtureRelease = {
  ...{ id: "plug", version: "1.0.0", title: "Steckdose", categories: ["device"] },
  devices: [{ type: "plug-switch", title: "Schaltsteckdose", description: "Vorher koppeln" }],
};

type DeviceTypeRow = { addon: string; type: string; catalog: string };

async function offered(ctx: Ctx) {
  const res = await ctx.call("GET", "/api/v1/marketplace/device-types");
  expect(res.status).toBe(200);
  const body = res.body as { types: DeviceTypeRow[]; errors: MarketplaceCatalogError[] };
  return { types: body.types.map((t) => `${t.catalog}/${t.addon}/${t.type}`), errors: body.errors };
}

describe("Gerätetypen aus dem Marketplace", () => {
  it("liefert die Typen eines Katalogs samt Texten", async () => {
    const ctx = await marketplaceCore([SWITCH, LIB]);
    const res = await ctx.call("GET", "/api/v1/marketplace/device-types");
    expect(res.body).toEqual({
      types: [
        expect.objectContaining({
          ...{ addon: "plug", type: "plug-switch", name: "plug.type.plug-switch" },
          ...{ tier: "official", channel: "stable", version: "1.0.0" },
        }),
      ],
      errors: [],
    });
    expect(res.body.types[0].texts.de.devices["plug-switch"]).toEqual({
      ...{ name: "Schaltsteckdose", description: "Vorher koppeln" },
    });
  });

  it("zeigt einen nicht erreichbaren fremden Katalog in errors", async () => {
    const ctx = await marketplaceCore([SWITCH]);
    ctx.third.publish([{ ...SWITCH, id: "other", devices: [{ type: "other-meter" }] }]);
    const body = { url: ctx.third.url, publicKey: OTHER_PUB, confirm: true };
    expect((await ctx.call("POST", "/api/v1/catalogs", body)).status).toBe(201);
    expect((await offered(ctx)).types).toEqual([
      "voltgate/plug/plug-switch",
      "third-test/other/other-meter",
    ]);
    ctx.third.files.clear();
    await ctx.call("POST", "/api/v1/catalogs/refresh");
    const { types, errors } = await offered(ctx);
    expect(types).toEqual(["voltgate/plug/plug-switch"]);
    const error = {
      code: "download-failed",
      message: expect.stringContaining("404"),
      details: expect.objectContaining({ status: 404 }),
    };
    expect(errors).toEqual([{ catalog: "third-test", error }]);
    const { catalogs } = (await ctx.call("GET", "/api/v1/catalogs")).body;
    expect(catalogs[1]).toMatchObject({ id: "third-test", state: "error", error });
  });

  it("lehnt ohne catalogKey einen Index ab, der nicht mit OFFICIAL_CATALOG_KEY signiert ist", async () => {
    const ctx = await marketplaceCore([SWITCH], false);
    expect(await offered(ctx)).toEqual({
      types: [],
      errors: [{ catalog: "voltgate", error: { ...REJECTED, message: expect.any(String) } }],
    });
  });

  it("nach der Installation steht der Typ bei den installierten", async () => {
    const ctx = await marketplaceCore([SWITCH]);
    await ctx.call("POST", "/api/v1/marketplace/install", { id: "plug" });
    expect((await offered(ctx)).types).toEqual([]);
    const installed = (await ctx.call("GET", "/api/v1/device-types")).body.types;
    expect(installed).toContainEqual(
      expect.objectContaining({ addon: "plug", type: "plug-switch" }),
    );
  });
});

describe("Angebote für die Discovery", () => {
  const MDNS = { discovery: { mdns: ["_plug._tcp"] } };

  it("liefert Angebote mit mDNS-Typen nur aus dem Cache, ohne installierte und inkompatible", async () => {
    const future = { ...SWITCH, ...MDNS, id: "future", engines: ">=99.0.0" };
    const ctx = await marketplaceCore([{ ...SWITCH, ...MDNS }, future, LIB]);
    await ctx.call("POST", "/api/v1/catalogs/refresh");
    const offers = () => core!.ctx.marketplace.discoveryOffers();
    expect(offers()).toEqual([
      expect.objectContaining({
        ...{ addon: "plug", catalog: "voltgate", tier: "official", mdns: ["_plug._tcp"] },
        texts: expect.objectContaining({
          de: { name: "Steckdose", description: "Test-Addon plug" },
        }),
      }),
    ]);
    // Ohne Netz: der Katalog ist weg, die Angebote kommen weiter aus dem Cache
    const files = new Map(ctx.catalog.files);
    ctx.catalog.files.clear();
    expect(offers().map((o) => o.addon)).toEqual(["plug"]);
    ctx.catalog.files = files;
    await ctx.call("POST", "/api/v1/marketplace/install", { id: "plug" });
    expect(offers()).toEqual([]);
  });
});

describe("Herunterfahren", () => {
  it("ein Abruf, der erst nach dem Stoppen endet, greift nicht mehr auf die Datenbank zu", async () => {
    const catalog = new FakeCatalog("http://catalog.test");
    catalog.publish([LIB]);
    let release = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    const inner = catalogFetch(catalog);
    const fetch: typeof globalThis.fetch = async (input, init) => {
      await gate;
      return inner(input, init);
    };
    const config = { catalogUrl: catalog.url, catalogKey: CATALOG_PUB };
    const started = await startTestCore(config, {}, { platform: { fetch } });
    const pending = started.ctx.marketplace.refresh();
    await started.stop();
    release();
    await expect(pending).resolves.toEqual([]);
  });
});
