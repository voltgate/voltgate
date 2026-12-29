import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AddonI18n } from "../../src/addons/i18n-registry.js";
import type { InstalledAddon } from "../../src/addons/store.js";
import { I18nRegistry } from "../../src/i18n/registry.js";
import { createLogger } from "../../src/logger.js";

let dir: string;
let lines: string[];
let registry: I18nRegistry;
let texts: AddonI18n;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "voltgate-i18n-"));
  lines = [];
  registry = new I18nRegistry();
  const push = (line: string) => void lines.push(line);
  texts = new AddonI18n(registry, createLogger({ sink: { out: push, err: push } }));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

function write(file: string, content: string | object): void {
  const path = join(dir, "i18n", file);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, typeof content === "string" ? content : JSON.stringify(content));
}

const addon = (enabled = true, locales?: string[]) =>
  ({ manifest: { id: "demo", ...(locales ? { locales } : {}) }, enabled, dir }) as InstalledAddon;

describe("AddonI18n", () => {
  it("lädt eigene Texte auch für inaktive Addons und entfernt sie wieder", async () => {
    write("de.json", { name: "Demo" });
    await texts.load(addon(false));
    expect(registry.translate("de", "demo.name")).toBe("Demo");
    texts.unload("demo");
    expect(registry.translate("de", "demo.name")).toBe("demo.name");
    expect(lines).toEqual([]);
  });

  it("defektes JSON: Warnung mit Dateiname, vorhandene Texte bleiben", async () => {
    write("de.json", { name: "Demo" });
    await texts.load(addon());
    write("de.json", { name: "Neu" });
    write("en.json", "{ kaputt");
    await texts.load(addon());
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain('level=warn msg="addon texts not loaded" addon=demo');
    expect(lines[0]).toContain("i18n/en.json: ");
    expect(registry.translate("de", "demo.name")).toBe("Demo");
  });

  it("ein Addon ohne Ordner `i18n` hat keine Texte und warnt nicht", async () => {
    await texts.load(addon());
    expect(lines).toEqual([]);
    expect(registry.translate("de", "demo.name")).toBe("demo.name");
  });

  it("meldet einen nicht lesbaren Ordner `i18n`", async () => {
    writeFileSync(join(dir, "i18n"), "eine Datei");
    await texts.load(addon());
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain("addon texts not loaded");
  });

  it("Sprachpakete gelten nur bei aktivem Addon und nur für Sprachen aus `locales`", async () => {
    write("fr/core.json", { greeting: "Bonjour" });
    write("it/core.json", { greeting: "Ciao" });
    const load = (enabled: boolean) => texts.load(addon(enabled, ["fr"]));
    await load(false);
    expect(registry.locales()).not.toContain("fr");
    await load(true);
    expect(registry.translate("fr", "core.greeting")).toBe("Bonjour");
    expect(registry.locales()).not.toContain("it");
    await load(false);
    expect(registry.locales()).not.toContain("fr");
  });
});
