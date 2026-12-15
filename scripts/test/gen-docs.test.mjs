import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { DOC, generate, loadSchemas } from "../gen-docs.mjs";
import { DESCRIPTIONS } from "../lib/doc-descriptions.mjs";

let schemas;
const doc = readFileSync(DOC, "utf8");

beforeAll(async () => {
  schemas = await loadSchemas();
});

/** Kopie der Beschreibungen mit einer Änderung in einem Abschnitt */
function withSection(section, texts) {
  return { ...DESCRIPTIONS, [section]: texts };
}

describe("gen-docs", () => {
  it("erzeugt die Referenz so, wie sie in docs/addon-development.md steht", async () => {
    expect(await generate(doc, schemas)).toBe(doc);
  });

  it("verlangt eine Beschreibung für jedes Schemafeld", async () => {
    const manifest = { ...DESCRIPTIONS.manifest };
    delete manifest.version;
    await expect(generate(doc, schemas, withSection("manifest", manifest))).rejects.toThrow(
      "Beschreibung fehlt für manifest:version",
    );
  });

  it("lehnt Beschreibungen ohne Schemafeld ab", async () => {
    const rpc = { ...DESCRIPTIONS.rpc, "core.kv.list": "gibt es nicht" };
    await expect(generate(doc, schemas, withSection("rpc", rpc))).rejects.toThrow(
      "Beschreibung ohne Schemafeld: rpc:core.kv.list",
    );
  });

  it("verlangt die Marker im Dokument", async () => {
    await expect(generate("# leer\n", schemas)).rejects.toThrow("<!-- gen-docs:manifest -->");
  });
});
