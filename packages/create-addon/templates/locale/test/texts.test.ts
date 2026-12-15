// Prüft die Texte des Sprachpakets: Namensräume, nur Texte, gültige Platzhalter `{name}`
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const PACK = fileURLToPath(new URL("../i18n/__LANG__/", import.meta.url));
const NAMESPACE = /^[a-z][a-z0-9-]{1,39}\.json$/;

/** Alle Texte als `schlüssel.pfad → wert`; andere Werte als Texte sind ein Fehler */
function flatten(value: unknown, prefix = ""): Record<string, unknown> {
  if (typeof value !== "object" || value === null) return { [prefix]: value };
  return Object.entries(value).reduce(
    (all, [key, child]) => ({ ...all, ...flatten(child, prefix ? `${prefix}.${key}` : key) }),
    {},
  );
}

describe("Sprachpaket __LANG__", () => {
  const files = readdirSync(PACK);

  it("hat Dateien je Namensraum (shell, core, <addon-id>)", () => {
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) expect(file).toMatch(NAMESPACE);
  });

  it.each(files)("%s enthält nur Texte mit gültigen Platzhaltern", (file) => {
    const texts = flatten(JSON.parse(readFileSync(PACK + file, "utf8")));
    for (const [key, text] of Object.entries(texts)) {
      expect(typeof text, key).toBe("string");
      expect(String(text).replace(/\{\w+\}/g, ""), key).not.toMatch(/[{}]/);
    }
  });
});
