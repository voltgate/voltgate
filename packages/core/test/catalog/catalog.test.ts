// Signatur und Inhalt des Index, Status der Einträge, Auflösung der Abhängigkeiten
import type { CatalogRelease } from "@voltgate/sdk/schema";
import { describe, expect, it } from "vitest";
import type { InstalledAddon } from "../../src/addons/store.js";
import type { CatalogRecord } from "../../src/catalog/catalogs-repo.js";
import { resolvePlan } from "../../src/catalog/resolve.js";
import { verifyCatalogIndex } from "../../src/catalog/source.js";
import { statusOf } from "../../src/catalog/status.js";
import { CATALOG_PUB, FakeCatalog, OTHER_PUB, manifestOf, type FixtureRelease } from "./fixture.js";

const API = "1.0.0-beta.12";
const OFFICIAL: CatalogRecord = {
  id: "voltgate",
  url: "http://catalog.test/index.json",
  publicKey: CATALOG_PUB,
  tier: "official",
};

function signed(catalog: FakeCatalog) {
  return {
    data: catalog.files.get(catalog.url) ?? new Uint8Array(),
    sig: new TextDecoder().decode(catalog.files.get(`${catalog.url}.minisig`)),
  };
}

function loadedOf(releases: FixtureRelease[]) {
  const catalog = new FakeCatalog("http://catalog.test");
  return [{ catalog: OFFICIAL, index: catalog.publish(releases) }];
}

function installed(r: FixtureRelease, extra: Partial<InstalledAddon> = {}): InstalledAddon {
  return {
    manifest: manifestOf(r) as unknown as InstalledAddon["manifest"],
    ...{ enabled: true, installedAt: 0, source: "catalog", tier: "official" },
    ...{ channel: null, catalog: "voltgate", settings: {}, dir: "/nonexistent" },
    ...extra,
  };
}

describe("Signatur des Index", () => {
  const catalog = new FakeCatalog("http://catalog.test");
  catalog.publish([{ id: "app", version: "1.0.0" }]);

  it("nimmt einen gültig signierten Index an", () => {
    const { data, sig } = signed(catalog);
    const index = verifyCatalogIndex(data, sig, CATALOG_PUB, catalog.url);
    expect(index.entries.map((e) => e.id)).toEqual(["app"]);
  });

  it("lehnt einen manipulierten Index ab", () => {
    const tampered = new FakeCatalog("http://catalog.test");
    tampered.publish([{ id: "app", version: "1.0.0" }]);
    tampered.tamper();
    const { data, sig } = signed(tampered);
    expect(() => verifyCatalogIndex(data, sig, CATALOG_PUB, catalog.url)).toThrow(
      expect.objectContaining({ code: "catalog-invalid" }),
    );
  });

  it("lehnt einen Index mit fremdem Schlüssel ab", () => {
    const { data, sig } = signed(catalog);
    expect(() => verifyCatalogIndex(data, sig, OTHER_PUB, catalog.url)).toThrow(
      expect.objectContaining({ code: "catalog-invalid" }),
    );
  });
});

describe("Status eines Eintrags", () => {
  const release = (engines: string, version = "1.2.0") =>
    ({ version, manifest: { engines: { voltgate: engines } } }) as CatalogRelease;

  it("vergleicht mit der installierten Version", () => {
    expect(statusOf(release("^1.0.0-beta"), null, API).status).toBe("available");
    expect(statusOf(release("^1.0.0-beta"), "1.1.0", API).status).toBe("update");
    expect(statusOf(release("^1.0.0-beta"), "1.2.0", API).status).toBe("installed");
    expect(statusOf(release("^1.0.0-beta"), "1.3.0", API).status).toBe("newer-installed");
  });

  it("meldet incompatible mit Grund, auch bei Vorabversionen", () => {
    expect(statusOf(release("^2.0.0"), null, API)).toEqual({
      status: "incompatible",
      reason: `requires voltgate API ^2.0.0, this is ${API}`,
    });
    expect(statusOf(release(">=1.0.0-beta.13"), null, API).status).toBe("incompatible");
    expect(statusOf(release(">=1.0.0-beta.12"), null, API).status).toBe("available");
    expect(statusOf(release("^1.0.0"), null, API).status).toBe("incompatible");
  });
});

describe("Auflösung der Abhängigkeiten", () => {
  it("installiert transitive Abhängigkeiten zuerst", () => {
    const loaded = loadedOf([
      { id: "app", version: "1.0.0", dependencies: { lib: "^1.0.0" } },
      { id: "lib", version: "1.0.0", dependencies: { base: "^1.0.0" } },
      { id: "base", version: "1.0.0" },
    ]);
    const plan = resolvePlan({ loaded, installed: [], api: API }, "app", "stable");
    expect(plan.map((s) => [s.id, s.action, s.requiredBy])).toEqual([
      ["base", "install", "lib"],
      ["lib", "install", "app"],
      ["app", "install", null],
    ]);
  });

  it("überspringt passende installierte Abhängigkeiten und aktiviert inaktive", () => {
    const lib = { id: "lib", version: "1.0.0" };
    const loaded = loadedOf([
      { id: "app", version: "1.0.0", dependencies: { lib: "^1.0.0" } },
      lib,
    ]);
    const active = resolvePlan({ loaded, installed: [installed(lib)], api: API }, "app", "stable");
    expect(active.map((s) => s.id)).toEqual(["app"]);
    const inactive = [installed(lib, { enabled: false })];
    const plan = resolvePlan({ loaded, installed: inactive, api: API }, "app", "stable");
    expect(plan.map((s) => [s.id, s.action])).toEqual([
      ["lib", "enable"],
      ["app", "install"],
    ]);
  });

  it("lehnt unpassende Versionsbereiche mit Erklärung ab", () => {
    const loaded = loadedOf([
      { id: "app", version: "1.0.0", dependencies: { lib: "^2.0.0" } },
      { id: "lib", version: "1.0.0" },
    ]);
    expect(() => resolvePlan({ loaded, installed: [], api: API }, "app", "stable")).toThrow(
      expect.objectContaining({
        code: "plan-conflict",
        message: "app needs lib ^2.0.0, but the plan has 1.0.0",
      }),
    );
  });

  it("erkennt Zyklen", () => {
    const loaded = loadedOf([
      { id: "a", version: "1.0.0", dependencies: { b: "^1.0.0" } },
      { id: "b", version: "1.0.0", dependencies: { a: "^1.0.0" } },
    ]);
    expect(() => resolvePlan({ loaded, installed: [], api: API }, "a", "stable")).toThrow(
      expect.objectContaining({ code: "plan-conflict", message: "Dependency cycle: a → b → a" }),
    );
  });

  it("nimmt beta nur für das gewählte Addon", () => {
    const loaded = loadedOf([
      { id: "app", version: "1.0.0", dependencies: { lib: "^1.0.0" } },
      { id: "app", version: "1.1.0-beta.1", channel: "beta", dependencies: { lib: "^1.0.0" } },
      { id: "lib", version: "1.0.0" },
      { id: "lib", version: "1.1.0-beta.1", channel: "beta" },
    ]);
    const plan = resolvePlan({ loaded, installed: [], api: API }, "app", "beta");
    expect(plan.map((s) => [s.id, s.version, s.channel])).toEqual([
      ["lib", "1.0.0", "stable"],
      ["app", "1.1.0-beta.1", "beta"],
    ]);
  });

  it("verweigert ein Downgrade und meldet „aktuell“", () => {
    const loaded = loadedOf([{ id: "app", version: "1.0.0" }]);
    const newer = [installed({ id: "app", version: "1.1.0" })];
    expect(() => resolvePlan({ loaded, installed: newer, api: API }, "app", "stable")).toThrow(
      expect.objectContaining({ code: "downgrade" }),
    );
    const same = [installed({ id: "app", version: "1.0.0" })];
    expect(() => resolvePlan({ loaded, installed: same, api: API }, "app", "stable")).toThrow(
      expect.objectContaining({ code: "up-to-date" }),
    );
  });

  it("verweigert ein Update, das installierte Addons bräche", () => {
    const loaded = loadedOf([{ id: "lib", version: "2.0.0" }]);
    const current = [
      installed({ id: "lib", version: "1.0.0" }),
      installed({ id: "app", version: "1.0.0", dependencies: { lib: "^1.0.0" } }),
    ];
    expect(() => resolvePlan({ loaded, installed: current, api: API }, "lib", "stable")).toThrow(
      expect.objectContaining({
        code: "plan-conflict",
        message: "app needs lib ^1.0.0, the update brings 2.0.0",
      }),
    );
  });

  it("lehnt inkompatible Abhängigkeiten und unbekannte Addons ab", () => {
    const loaded = loadedOf([
      { id: "app", version: "1.0.0", dependencies: { lib: "^1.0.0" } },
      { id: "lib", version: "1.0.0", engines: "^2.0.0" },
    ]);
    expect(() => resolvePlan({ loaded, installed: [], api: API }, "app", "stable")).toThrow(
      expect.objectContaining({ code: "plan-conflict" }),
    );
    expect(() => resolvePlan({ loaded, installed: [], api: API }, "nope", "stable")).toThrow(
      expect.objectContaining({ code: "not-in-catalog" }),
    );
  });
});
