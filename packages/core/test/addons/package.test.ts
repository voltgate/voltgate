import { strToU8, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { readAddonDir, readAddonZip } from "../../src/addons/package.js";
import { HELLO_DIST, readTree, zipAddon } from "../helpers.js";

function codeOf(fn: () => unknown): string {
  try {
    fn();
  } catch (err) {
    return (err as { code: string }).code;
  }
  return "none";
}

describe("readAddonZip", () => {
  it("liest ein gültiges Paket, auch mit gemeinsamem Wurzelordner", () => {
    expect(readAddonZip(zipAddon(HELLO_DIST)).manifest.id).toBe("hello-worker");
    const nested = Object.fromEntries(
      Object.entries(readTree(HELLO_DIST)).map(([k, v]) => [`hello/${k}`, v]),
    );
    expect(readAddonZip(zipSync(nested)).files.has("worker.mjs")).toBe(true);
  });

  it("nennt den Pfad eines Manifestfehlers", () => {
    const zip = zipAddon(HELLO_DIST, {
      settings: { fields: [{ type: "colour", key: "x", label: "hello-worker.x" }] },
    });
    try {
      readAddonZip(zip);
    } catch (err) {
      expect((err as { details: { field: string } }).details.field).toBe("settings.fields[0].type");
    }
  });

  it.each([
    ["zip-slip", () => readAddonZip(zipSync({ "../evil.txt": strToU8("x") }))],
    ["zip-invalid", () => readAddonZip(strToU8("kein zip"))],
    ["too-large", () => readAddonZip(zipAddon(HELLO_DIST), { maxBytes: 100, maxFiles: 1000 })],
    ["too-many-files", () => readAddonZip(zipAddon(HELLO_DIST), { maxBytes: 1e9, maxFiles: 2 })],
    ["manifest-missing", () => readAddonZip(zipSync({ "worker.mjs": strToU8("") }))],
    ["entry-missing", () => readAddonZip(zipAddon(HELLO_DIST, { worker: "other.mjs" }))],
  ])("%s", (code, fn) => {
    expect(codeOf(fn)).toBe(code);
  });

  it("verlangt eigene Texte de und en", () => {
    const files = readTree(HELLO_DIST);
    delete files["i18n/en.json"];
    const error = (() => {
      try {
        readAddonZip(zipSync(files));
      } catch (err) {
        return err as { code: string; details: { path: string } };
      }
    })();
    expect(error).toMatchObject({ code: "entry-missing", details: { path: "i18n/en.json" } });
  });

  it("akzeptiert ein Sprachpaket unter i18n/<lang>/<namespace>.json", () => {
    const manifest = {
      id: "lang-fr",
      version: "1.0.0",
      license: "MIT",
      name: "lang-fr.name",
      description: "lang-fr.description",
      engines: { voltgate: "^1.0.0-beta" },
      categories: ["locale"],
      locales: ["fr"],
    };
    const zip = zipSync({
      "voltgate-addon.json": strToU8(JSON.stringify(manifest)),
      "i18n/fr/core.json": strToU8(JSON.stringify({ error: { internal: "Erreur interne" } })),
    });
    expect(readAddonZip(zip).manifest.locales).toEqual(["fr"]);
  });
});

describe("readAddonDir", () => {
  it("liest einen gebauten Ordner", async () => {
    const pkg = await readAddonDir(HELLO_DIST);
    expect([...pkg.files.keys()].sort()).toEqual([
      "THIRD_PARTY_NOTICES.md",
      "i18n/de.json",
      "i18n/en.json",
      "views/card.js",
      "views/missing.js",
      "voltgate-addon.json",
      "worker.mjs",
    ]);
  });
});
