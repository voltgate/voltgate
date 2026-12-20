import { readFileSync } from "node:fs";
import type { TSchema } from "typebox";
import { describe, expect, it } from "vitest";
import { catalogExcerpt } from "../../src/internal/catalog-excerpt.js";
import { schemaIssues } from "../../src/internal/validate.js";
import { CatalogManifest } from "../../src/schema/catalog.js";
import type { AddonManifest } from "../../src/schema/manifest.js";

const MANIFEST: AddonManifest = {
  ...{ id: "goe", version: "1.0.0", license: "MIT", name: "goe.name" },
  ...{ description: "goe.description", engines: { voltgate: "^1.0.0-beta" } },
  categories: ["device"],
  worker: "worker.mjs",
  devices: [
    {
      ...{ type: "goe-charger", name: "goe.type.charger", description: "goe.type.hint" },
      ...{ recommended: true, provides: ["charger@1", "meter.power@1"] },
      config: { fields: [{ type: "host", key: "host", label: "goe.field.host" }] },
      pollInterval: 5,
    },
    { type: "goe-meter", name: "goe.type.meter", provides: ["meter.power@1"] },
  ],
  discovery: { mdns: ["_go-e._tcp"], scan: true },
};

const json = (value: unknown) => new TextEncoder().encode(JSON.stringify(value));

const FILES = {
  "i18n/de.json": json({
    name: "go-e",
    description: "Wallbox go-e",
    type: { charger: "go-e Charger", hint: "HTTP API v2 aktivieren", meter: "go-e Zähler" },
  }),
  "i18n/en.json": json({
    name: "go-e",
    description: "go-e wallbox",
    type: { charger: "go-e Charger", hint: "x".repeat(2500) },
  }),
};

describe("catalogExcerpt", () => {
  it("übernimmt Gerätetypen ohne Config und mDNS ohne scan", () => {
    const { manifest } = catalogExcerpt(MANIFEST, FILES);
    expect(manifest.devices).toEqual([
      {
        ...{ type: "goe-charger", name: "goe.type.charger", description: "goe.type.hint" },
        ...{ recommended: true, provides: ["charger@1", "meter.power@1"] },
      },
      { type: "goe-meter", name: "goe.type.meter", provides: ["meter.power@1"] },
    ]);
    expect(manifest.discovery).toEqual({ mdns: ["_go-e._tcp"] });
    expect(manifest).toMatchObject({ dependencies: {}, permissions: {}, locales: [] });
    expect(schemaIssues(CatalogManifest, manifest)).toEqual([]);
  });

  it("legt mDNS-Typen außerhalb des alten Musters unter extraMdns ab", () => {
    const discovery = { mdns: ["_shelly._tcp", "_go-e_go-eCharger._tcp"] };
    const { manifest } = catalogExcerpt({ ...MANIFEST, discovery }, FILES);
    expect(manifest.discovery).toEqual({
      mdns: ["_shelly._tcp"],
      extraMdns: ["_go-e_go-eCharger._tcp"],
    });
    expect(schemaIssues(CatalogManifest, manifest)).toEqual([]);
    const onlyNew = { mdns: ["_go-e_go-eCharger._tcp"] };
    const extra = catalogExcerpt({ ...MANIFEST, discovery: onlyNew }, FILES).manifest;
    expect(extra.discovery).toEqual({ extraMdns: ["_go-e_go-eCharger._tcp"] });
    expect(catalogExcerpt(MANIFEST, FILES).manifest.discovery).not.toHaveProperty("extraMdns");
  });

  it("legt neue Berechtigungen unter extraPermissions ab", () => {
    const permissions = { network: ["api.test"], location: "read" as const };
    const { manifest } = catalogExcerpt({ ...MANIFEST, permissions }, FILES);
    expect(manifest.permissions).toEqual({ network: ["api.test"] });
    expect(manifest.extraPermissions).toEqual({ location: "read" });
    expect(schemaIssues(CatalogManifest, manifest)).toEqual([]);
    expect(catalogExcerpt(MANIFEST, FILES).manifest).not.toHaveProperty("extraPermissions");
  });

  it("liefert Texte der Gerätetypen je Sprache, gekürzt", () => {
    const { manifest } = catalogExcerpt(MANIFEST, FILES);
    expect(manifest.texts.de).toEqual({
      ...{ name: "go-e", description: "Wallbox go-e" },
      devices: {
        "goe-charger": { name: "go-e Charger", description: "HTTP API v2 aktivieren" },
        "goe-meter": { name: "go-e Zähler" },
      },
    });
    expect(manifest.texts.en?.devices?.["goe-charger"]?.description).toHaveLength(2000);
    expect(manifest.texts.en?.devices?.["goe-meter"]).toBeUndefined();
  });

  it("meldet Gerätetypen ohne Namen je Sprache", () => {
    expect(catalogExcerpt(MANIFEST, FILES).missingTexts).toEqual([
      { type: "goe-meter", lang: "en" },
    ]);
    const onlyDe = { "i18n/de.json": FILES["i18n/de.json"] };
    expect(catalogExcerpt(MANIFEST, onlyDe).missingTexts).toEqual([
      { type: "goe-charger", lang: "en" },
      { type: "goe-meter", lang: "en" },
    ]);
  });

  it("lässt devices und discovery weg, wenn das Manifest keine hat", () => {
    const plain: AddonManifest = { ...MANIFEST, devices: undefined, discovery: { scan: true } };
    const { manifest, missingTexts } = catalogExcerpt(plain, FILES);
    expect(manifest).not.toHaveProperty("devices");
    expect(manifest).not.toHaveProperty("discovery");
    expect(manifest.texts.de).not.toHaveProperty("devices");
    expect(missingTexts).toEqual([]);
  });

  it("nimmt ohne eigene Texte die Id als englischen Namen", () => {
    const pack: AddonManifest = { ...MANIFEST, devices: undefined, categories: ["locale"] };
    expect(catalogExcerpt(pack, {}).manifest.texts).toEqual({
      en: { name: "goe", description: "" },
    });
  });
});

describe("catalogExcerpt mit replaces", () => {
  it("übernimmt replaces nicht; der Index besteht das Schema von Core 0.8.0", () => {
    const schema = JSON.parse(
      readFileSync(new URL("../fixtures/catalog-index-0.8.0.schema.json", import.meta.url), "utf8"),
    ) as TSchema;
    const [charger, meter] = MANIFEST.devices ?? [];
    const replaces = [{ type: "goe-old", provides: ["meter.power@1"] }];
    const withReplaces = { ...MANIFEST, devices: [{ ...charger, replaces }, meter] };
    const { manifest } = catalogExcerpt(withReplaces, FILES);
    expect(JSON.stringify(manifest)).not.toContain("replaces");
    const release = { version: "1.0.0", url: "https://x.test/goe.zip", sha256: "a".repeat(64) };
    const entry = { id: "goe", tier: "official", homepage: "https://x.test", license: "MIT" };
    const index = {
      generated: "2026-12-18T00:00:00Z",
      entries: [{ ...entry, channels: { stable: { ...release, manifest } } }],
    };
    expect(schemaIssues(schema, index)).toEqual([]);
  });
});
