// ADR-031: Shell und mitgelieferte Views setzen Farben nur über Theme-Tokens (var(--voltgate-color-…))
import { readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = resolve(import.meta.dirname, "../..");
const COLOR = /#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})(?![\w-])|\brgba?\(/gi;

/** Alle `.ts`-Dateien unter `dir`, rekursiv */
function sources(dir) {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".ts"))
    .map((entry) => join(entry.parentPath, entry.name));
}

function viewSources() {
  const addons = join(ROOT, "addons");
  return readdirSync(addons)
    .filter((name) => name.startsWith("view-"))
    .flatMap((name) => sources(join(addons, name, "src")));
}

/** Treffer als `datei:zeile: text` */
function colorHits(files) {
  return files.flatMap((file) =>
    readFileSync(file, "utf8")
      .split("\n")
      .flatMap((line, index) =>
        line.match(COLOR) ? [`${relative(ROOT, file)}:${index + 1}: ${line.trim()}`] : [],
      ),
  );
}

describe("feste Farbwerte", () => {
  it("erkennt Hex- und rgb-Werte, aber keine Routen oder Ids", () => {
    const hits = (text) => text.match(COLOR) ?? [];
    expect(hits("color: #fff; border: #0b62c4; x: rgba(0, 0, 0, 0.5)")).toHaveLength(3);
    expect(hits('href="#/settings" id="#add-device" #field-abc')).toHaveLength(0);
  });

  it("gibt es nicht in Shell und mitgelieferten Views", () => {
    const files = [...sources(join(ROOT, "packages/shell/src")), ...viewSources()];
    expect(files.length).toBeGreaterThan(10);
    expect(colorHits(files)).toEqual([]);
  });
});
