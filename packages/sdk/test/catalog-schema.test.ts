// Kompatibilität des Katalog-Index in beide Richtungen: alte Cores lesen neue Indizes, neue Cores
// alte; spätere Zusatzfelder in den neuen Objekten brechen nichts
import { describe, expect, it } from "vitest";
import { schemaIssues } from "../src/internal/validate.js";
import { CatalogIndex } from "../src/schema/catalog.js";
import { CatalogIndexBeta16 } from "./fixtures/catalog-schema-beta16.js";
import { readFileSync } from "node:fs";
import type { TSchema } from "typebox";

/** JSON-Schema von `CatalogIndex` aus Core 0.8.0 (eingefroren, → ADR-011) */
const CatalogIndex080 = JSON.parse(
  readFileSync(new URL("fixtures/catalog-index-0.8.0.schema.json", import.meta.url), "utf8"),
) as TSchema;

/** JSON-Schema von `CatalogIndex` aus Core 0.10, der letzten Version ohne `extraMdns` (eingefroren, → ADR-011) */
const CatalogIndex0104 = JSON.parse(
  readFileSync(new URL("fixtures/catalog-index-0.10.4.schema.json", import.meta.url), "utf8"),
) as TSchema;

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

  it("neue Berechtigungen unter extraPermissions lesen auch Cores 0.8.0", () => {
    const index = indexWith({ ...NEW_MANIFEST, extraPermissions: { location: "read", x: {} } });
    expect(schemaIssues(CatalogIndex080, index)).toEqual([]);
    expect(schemaIssues(CatalogIndex, index)).toEqual([]);
  });

  it("mDNS-Typen unter extraMdns lesen auch ältere Cores (bis 0.10)", () => {
    const discovery = { mdns: ["_go-e._tcp"], extraMdns: ["_go-e_go-eCharger._tcp"] };
    const index = indexWith({ ...NEW_MANIFEST, discovery });
    expect(schemaIssues(CatalogIndex0104, index)).toEqual([]);
    expect(schemaIssues(CatalogIndex080, index)).toEqual([]);
    expect(schemaIssues(CatalogIndex, index)).toEqual([]);
  });

  it("_go-e_go-eCharger._tcp unter mdns wäre für ältere Cores ungültig (deshalb extraMdns)", () => {
    const index = indexWith({ ...NEW_MANIFEST, discovery: { mdns: ["_go-e_go-eCharger._tcp"] } });
    expect(schemaIssues(CatalogIndex0104, index).length).toBeGreaterThan(0);
    expect(schemaIssues(CatalogIndex080, index).length).toBeGreaterThan(0);
    expect(schemaIssues(CatalogIndex, index).length).toBeGreaterThan(0);
    const badExtra = indexWith({ ...NEW_MANIFEST, discovery: { extraMdns: ["go-e"] } });
    expect(schemaIssues(CatalogIndex, badExtra).length).toBeGreaterThan(0);
  });

  it("permissions.location wäre für Cores 0.8.0 ungültig (deshalb extraPermissions)", () => {
    const index = indexWith({ ...NEW_MANIFEST, permissions: { location: "read" } });
    expect(schemaIssues(CatalogIndex080, index).length).toBeGreaterThan(0);
    expect(schemaIssues(CatalogIndex, index).length).toBeGreaterThan(0);
  });

  it("added, published und notes lesen der neue Core und Cores 0.8.0", () => {
    const index = indexWith(NEW_MANIFEST);
    const entry = index.entries[0];
    Object.assign(entry, { added: "2026-12-18" });
    Object.assign(entry.channels.stable, { published: "2026-12-18", notes: "- Neu: Wetter" });
    expect(schemaIssues(CatalogIndex080, index)).toEqual([]);
    expect(schemaIssues(CatalogIndex, index)).toEqual([]);
    expect(schemaIssues(CatalogIndex, indexWith(NEW_MANIFEST))).toEqual([]);
  });

  it("lehnt kein Datum und zu lange Hinweise ab", () => {
    const wrongDate = indexWith(NEW_MANIFEST);
    Object.assign(wrongDate.entries[0], { added: "18.12.2026" });
    expect(schemaIssues(CatalogIndex, wrongDate).length).toBeGreaterThan(0);
    const long = indexWith(NEW_MANIFEST);
    Object.assign(long.entries[0].channels.stable, { notes: "x".repeat(4001) });
    expect(schemaIssues(CatalogIndex, long).length).toBeGreaterThan(0);
  });
});
