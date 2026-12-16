// Kompatibilität des Katalog-Index in beide Richtungen: alte Cores lesen neue Indizes, neue Cores
// alte; spätere Zusatzfelder in den neuen Objekten brechen nichts
import { describe, expect, it } from "vitest";
import { schemaIssues } from "../src/internal/validate.js";
import { CatalogIndex } from "../src/schema/catalog.js";
import { CatalogIndexBeta16 } from "./fixtures/catalog-schema-beta16.js";

const BASE_MANIFEST = {
  ...{ name: "goe.name", description: "goe.description", categories: ["device"] },
  ...{ dependencies: {}, permissions: {}, engines: { voltgate: "^1.0.0-beta" }, locales: [] },
};

function indexWith(manifest: object) {
  const release = { version: "1.0.0", url: "https://x.test/goe.zip", sha256: "a".repeat(64) };
  const entry = { id: "goe", tier: "official", homepage: "https://x.test", license: "MIT" };
  return {
    generated: "2026-12-16T00:00:00Z",
    entries: [{ ...entry, channels: { stable: { ...release, manifest } } }],
  };
}

const NEW_MANIFEST = {
  ...BASE_MANIFEST,
  texts: {
    de: {
      ...{ name: "go-e", description: "Wallbox" },
      devices: { "goe-charger": { name: "go-e Charger", description: "HTTP API v2" } },
    },
  },
  devices: [
    {
      ...{ type: "goe-charger", name: "goe.type.charger", description: "goe.type.hint" },
      ...{ recommended: true, provides: ["charger@1"] },
    },
  ],
  discovery: { mdns: ["_go-e._tcp"] },
};

describe("Katalog-Index", () => {
  it("ein Index mit Gerätetypen besteht das Schema von beta.16", () => {
    const index = indexWith(NEW_MANIFEST);
    expect(schemaIssues(CatalogIndexBeta16, index)).toEqual([]);
    expect(schemaIssues(CatalogIndex, index)).toEqual([]);
  });

  it("ein Index ohne die neuen Felder besteht das neue Schema", () => {
    const old = indexWith({ ...BASE_MANIFEST, texts: { en: { name: "go-e", description: "" } } });
    expect(schemaIssues(CatalogIndexBeta16, old)).toEqual([]);
    expect(schemaIssues(CatalogIndex, old)).toEqual([]);
  });

  it("nimmt unbekannte Zusatzfelder in den neuen Objekten an", () => {
    const [device] = NEW_MANIFEST.devices;
    const future = indexWith({
      ...NEW_MANIFEST,
      texts: {
        de: {
          ...NEW_MANIFEST.texts.de,
          devices: { "goe-charger": { name: "go-e Charger", icon: "plug" } },
        },
      },
      devices: [{ ...device, category: "charger" }],
      discovery: { mdns: ["_go-e._tcp"], ssdp: ["urn:x"] },
    });
    expect(schemaIssues(CatalogIndex, future)).toEqual([]);
    expect(schemaIssues(CatalogIndexBeta16, future)).toEqual([]);
  });

  it("lehnt ungültige Gerätetypen und mDNS-Typen ab", () => {
    const [device] = NEW_MANIFEST.devices;
    const bad = indexWith({
      ...NEW_MANIFEST,
      devices: [{ ...device, type: "Go E" }],
      discovery: { mdns: ["go-e"] },
    });
    expect(schemaIssues(CatalogIndex, bad).length).toBeGreaterThan(0);
  });
});
