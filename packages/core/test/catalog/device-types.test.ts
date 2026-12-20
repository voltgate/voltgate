// Gerätetypen aus den Katalogen für den Dialog „Gerät hinzufügen“
import type { CatalogIndex } from "@voltgate/sdk/schema";
import { describe, expect, it } from "vitest";
import type { InstalledAddon } from "../../src/addons/store.js";
import type { CatalogRecord } from "../../src/catalog/catalogs-repo.js";
import {
  catalogOffers,
  discoveryOffers,
  marketplaceDeviceTypes,
} from "../../src/catalog/device-types.js";
import type { LoadedCatalog } from "../../src/catalog/view.js";
import { CATALOG_PUB, FakeCatalog, OTHER_PUB, manifestOf, type FixtureRelease } from "./fixture.js";

const API = "1.0.0-beta.17";
const OFFICIAL: CatalogRecord = {
  ...{ id: "voltgate", url: "http://catalog.test/index.json" },
  ...{ publicKey: CATALOG_PUB, tier: "official" },
};
const THIRD: CatalogRecord = {
  ...{ id: "third-test", url: "http://third.test/index.json" },
  ...{ publicKey: OTHER_PUB, tier: "third-party" },
};

const GOE: FixtureRelease = {
  ...{ id: "goe", version: "1.0.0", title: "go-e", categories: ["device"] },
  devices: [
    {
      ...{ type: "goe-charger", title: "go-e Charger", description: "HTTP API v2 aktivieren" },
      ...{ recommended: true, provides: ["charger@1", "meter.power@1"] },
    },
  ],
  discovery: { mdns: ["_go-e._tcp"] },
};
const SHELLY: FixtureRelease = {
  ...{ id: "shelly", version: "1.0.0", categories: ["device"] },
  devices: [{ type: "shelly", title: "Shelly-Schalter" }],
};

function loaded(releases: FixtureRelease[], catalog = OFFICIAL): LoadedCatalog {
  const fake = new FakeCatalog(catalog.url.replace("/index.json", ""));
  return { catalog, index: fake.publish(releases) };
}

function installed(r: FixtureRelease): InstalledAddon {
  return {
    manifest: manifestOf(r) as unknown as InstalledAddon["manifest"],
    ...{ enabled: false, installedAt: 0, source: "catalog", tier: "official" },
    ...{ channel: null, catalog: "voltgate", settings: {}, dir: "/nonexistent" },
  };
}

function types(catalogs: LoadedCatalog[], installedAddons: InstalledAddon[] = []) {
  return marketplaceDeviceTypes(catalogOffers(catalogs, installedAddons, API));
}

describe("Gerätetypen aus dem Katalog", () => {
  it("liefert Typ, Herkunft und die Texte der Gerätetypen", () => {
    const [charger] = types([loaded([GOE])]);
    expect(charger).toEqual({
      ...{ addon: "goe", type: "goe-charger", name: "goe.type.goe-charger" },
      ...{ description: "goe.typeHint.goe-charger", recommended: true },
      ...{ provides: ["charger@1", "meter.power@1"], catalog: "voltgate", tier: "official" },
      ...{ channel: "stable", version: "1.0.0", texts: expect.any(Object) },
    });
    expect(charger?.texts.de?.devices).toEqual({
      "goe-charger": { name: "go-e Charger", description: "HTTP API v2 aktivieren" },
    });
  });

  it("lässt installierte und inkompatible Addons weg", () => {
    const incompatible = { ...SHELLY, id: "old", engines: "^0.9.0" };
    const result = types([loaded([GOE, SHELLY, incompatible])], [installed(SHELLY)]);
    expect(result.map((t) => t.addon)).toEqual(["goe"]);
  });

  it("lässt Addons nur mit Beta weg", () => {
    const beta = { ...GOE, version: "1.1.0-beta.1", channel: "beta" as const };
    expect(types([loaded([beta])])).toEqual([]);
    expect(types([loaded([GOE, beta])]).map((t) => t.version)).toEqual(["1.0.0"]);
  });

  it("nimmt bei gleicher Id den Eintrag des offiziellen Katalogs", () => {
    const other = { ...GOE, version: "2.0.0" };
    const result = types([loaded([GOE]), loaded([other], THIRD)]);
    expect(result.map((t) => [t.catalog, t.tier, t.version])).toEqual([
      ["voltgate", "official", "1.0.0"],
    ]);
    const fromThird = types([loaded([SHELLY]), loaded([other], THIRD)]);
    expect(fromThird.find((t) => t.addon === "goe")).toMatchObject({ tier: "third-party" });
  });

  it("lässt Addons ohne Gerätetypen weg", () => {
    expect(types([loaded([{ id: "lib", version: "1.0.0" }])])).toEqual([]);
  });

  it("liest einen alten Index ohne die neuen Felder ohne Fehler", () => {
    const current = loaded([GOE]);
    const old = structuredClone<CatalogIndex>(current.index);
    for (const entry of old.entries) {
      const manifest = entry.channels.stable?.manifest;
      if (!manifest) continue;
      delete manifest.devices;
      delete manifest.discovery;
      for (const texts of Object.values(manifest.texts)) delete texts.devices;
    }
    expect(types([{ catalog: OFFICIAL, index: old }])).toEqual([]);
    expect(catalogOffers([{ catalog: OFFICIAL, index: old }], [], API)).toHaveLength(1);
  });
});

describe("Angebote für die Discovery", () => {
  it("führt mdns und extraMdns zusammen, kleingeschrieben", () => {
    const discovery = { mdns: ["_go-e._tcp", "_go-e_go-eCharger._tcp"] };
    const offers = catalogOffers([loaded([{ ...GOE, discovery }, SHELLY])], [], API);
    expect(offers[0]?.release.manifest.discovery).toEqual({
      mdns: ["_go-e._tcp"],
      extraMdns: ["_go-e_go-eCharger._tcp"],
    });
    expect(discoveryOffers(offers)).toEqual([
      expect.objectContaining({ addon: "goe", mdns: ["_go-e._tcp", "_go-e_go-echarger._tcp"] }),
    ]);
  });

  it("liest einen Index mit nur extraMdns", () => {
    const offers = catalogOffers([loaded([GOE])], [], API);
    const release = offers[0].release;
    release.manifest.discovery = { extraMdns: ["_Go-E_X._tcp"] };
    expect(discoveryOffers(offers).map((offer) => offer.mdns)).toEqual([["_go-e_x._tcp"]]);
  });
});
