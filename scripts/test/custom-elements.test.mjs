// Shell und @voltgate/ui definieren jedes Custom Element genau einmal; ein doppelter Name wirft beim
// Laden, und die ganze Shell bleibt leer
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = resolve(import.meta.dirname, "../..");
const DEFINE = /(?:customElements\.define|defineElement)\(\s*"([a-z0-9-]+)"/g;

/** Alle `.ts`-Dateien unter `dir`, rekursiv */
function sources(dir) {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".ts"))
    .map((entry) => join(entry.parentPath, entry.name));
}

describe("Custom Elements", () => {
  it("Shell und @voltgate/ui definieren jeden Namen genau einmal", () => {
    const files = ["packages/shell/src", "packages/ui/src"].flatMap((dir) =>
      sources(join(ROOT, dir)),
    );
    const names = files.flatMap((file) =>
      [...readFileSync(file, "utf8").matchAll(DEFINE)].map((match) => match[1]),
    );
    expect(names.length).toBeGreaterThan(20);
    expect(names.filter((name, index) => names.indexOf(name) !== index)).toEqual([]);
  });
});
