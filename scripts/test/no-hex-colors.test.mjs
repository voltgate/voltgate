// ADR-031: Shell und mitgelieferte Views setzen Farben nur über Theme-Tokens (var(--voltgate-color-…))
import { readFileSync } from "node:fs";
import { relative } from "node:path";
import { describe, expect, it } from "vitest";
import { ROOT, shellSources, viewSources } from "./ui-sources.mjs";

const COLOR = /#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})(?![\w-])|\brgba?\(/gi;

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
    const files = [...shellSources(), ...viewSources()];
    expect(files.length).toBeGreaterThan(10);
    expect(colorHits(files)).toEqual([]);
  });
});
