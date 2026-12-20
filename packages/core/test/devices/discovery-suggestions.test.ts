// Reine Teile der Discovery: Quellen und Vorschläge, Vergleich der Typen ohne Groß- und Kleinschreibung
import type { AddonManifest, MdnsService } from "@voltgate/sdk/schema";
import { describe, expect, it } from "vitest";
import type { InstalledAddon } from "../../src/addons/store.js";
import {
  inactiveSources,
  searchTypes,
  suggestionsFor,
  type RunningSource,
} from "../../src/devices/discovery-suggestions.js";

function installed(mdns: string[], enabled = false): InstalledAddon {
  const manifest = {
    ...{ id: "hello", version: "1.0.0", license: "MIT", name: "hello.name" },
    ...{ description: "hello.description", engines: { voltgate: "^1.0.0-beta" } },
    ...{ categories: ["device"], worker: "worker.mjs", discovery: { mdns } },
  } as AddonManifest;
  return {
    ...{ manifest, enabled, installedAt: 0, source: "upload", tier: "local" },
    ...{ channel: null, catalog: null, settings: {}, dir: "/nonexistent" },
  };
}

function service(type: string): MdnsService {
  return { name: "flur", type, host: "flur.local", addresses: ["10.0.0.9"], port: 80, txt: {} };
}

describe("Discovery-Vorschläge", () => {
  it("vergleicht Typen aus Manifest und Treffer ohne Groß- und Kleinschreibung", () => {
    const sources = inactiveSources([installed(["_Hello_Test._tcp", "_hello_test._tcp"])]);
    expect(sources.map((source) => source.mdns)).toEqual([["_hello_test._tcp"]]);
    const suggestions = suggestionsFor([service("_hello_test._tcp")], [], sources, () => 5);
    expect(suggestions).toEqual([
      expect.objectContaining({ addon: "hello", action: "enable", found: 5 }),
    ]);
    expect(suggestions[0]?.service.type).toBe("_hello_test._tcp");
  });

  it("schlägt nichts vor, wenn ein laufendes Addon den Typ in anderer Schreibweise bedient", () => {
    const sources = inactiveSources([installed(["_hello_test._tcp"])]);
    const running: RunningSource[] = [{ id: "other", mdns: ["_Hello_Test._tcp"], scan: false }];
    expect(suggestionsFor([service("_HELLO_TEST._tcp")], running, sources, () => 0)).toEqual([]);
  });

  it("aktive Addons sind keine Quelle für Vorschläge; Suchtypen ohne Doppelte", () => {
    expect(inactiveSources([installed(["_x._tcp"], true)])).toEqual([]);
    const sources = inactiveSources([installed(["_Hello_Test._tcp"])]);
    const running: RunningSource[] = [{ id: "a", mdns: ["_hello_test._tcp"], scan: false }];
    expect(searchTypes(running, sources)).toEqual(["_hello_test._tcp"]);
  });
});
