import { buildAddon } from "@voltgate/cli";
import { ADDON_ID_PATTERN } from "@voltgate/sdk/schema";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { parseCli } from "../src/cli.js";
import { ADDON_ID } from "../src/create.js";
import { createAddon, packageVersion, TEMPLATES, templatesDir } from "../src/index.js";

const ROOT = resolve(import.meta.dirname, "../../..");

/** Im Repo, damit @voltgate/sdk und @voltgate/cli über node_modules auflösbar sind */
function tempDir(): string {
  const base = join(ROOT, "node_modules/.cache");
  mkdirSync(base, { recursive: true });
  return mkdtempSync(join(base, "voltgate-create-"));
}

function allFiles(dir: string): string[] {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name).slice(dir.length + 1));
}

describe("create-addon", () => {
  it.each(TEMPLATES)("legt die Vorlage %s an und baut sie", async (template) => {
    const dir = join(tempDir(), "my-addon");
    await createAddon({ name: "my-addon", template, dir, lang: "fr" });
    const files = allFiles(dir);
    expect(files).toEqual(
      expect.arrayContaining([".gitignore", ".github/workflows/ci.yml", "LICENSE", "README.md"]),
    );
    expect(files.some((file) => file.includes("__") || file.includes("package.extra"))).toBe(false);
    // Die MIT-0-Lizenz gilt für die Vorlagen selbst, das neue Projekt bekommt die aus _shared
    expect(readFileSync(join(dir, "LICENSE"), "utf8")).toContain("Apache License");
    for (const file of files)
      expect(readFileSync(join(dir, file), "utf8")).not.toMatch(/__[A-Z]+__/);
    const pkg = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
    expect(pkg.devDependencies["@voltgate/sdk"]).toBe(`^${packageVersion()}`);
    expect(pkg.scripts.dev).toBe("voltgate-addon dev");
    const built = await buildAddon({ dir });
    expect(existsSync(join(built, "voltgate-addon.json"))).toBe(true);
  });

  it("ersetzt Namen, Klasse und Sprache", async () => {
    const dir = join(tempDir(), "solar-card");
    await createAddon({ name: "solar-card", template: "view", dir });
    const card = readFileSync(join(dir, "src/views/card.ts"), "utf8");
    expect(card).toContain("export class SolarCardCard extends LitElement");
    expect(card).toContain('const NS = "solar-card";');
    expect(card).toContain("customElements.define(`${NS}-card`, SolarCardCard)");
    const locale = join(tempDir(), "locale-it");
    await createAddon({ name: "locale-it", template: "locale", dir: locale, lang: "it" });
    expect(existsSync(join(locale, "i18n/it/shell.json"))).toBe(true);
  });

  it("lehnt ungültige Namen und volle Zielordner ab", async () => {
    await expect(createAddon({ name: "My Addon", template: "device" })).rejects.toThrow(
      /not a valid/,
    );
    const dir = tempDir();
    writeFileSync(join(dir, "x"), "");
    await expect(createAddon({ name: "x-y", template: "device", dir })).rejects.toThrow(
      /not empty/,
    );
  });

  it("nimmt lokale Tarballs für @voltgate/sdk und @voltgate/cli", () => {
    const dir = tempDir();
    for (const name of ["voltgate-sdk-0.1.0.tgz", "voltgate-cli-0.1.0.tgz"])
      writeFileSync(join(dir, name), "");
    expect(parseCli(["a-b", "--template", "view", "--packages", dir])).toMatchObject({
      template: "view",
      sdkSpec: `file:${join(dir, "voltgate-sdk-0.1.0.tgz")}`,
      cliSpec: `file:${join(dir, "voltgate-cli-0.1.0.tgz")}`,
    });
    expect(() => parseCli(["a-b", "--template", "app"])).toThrow(/Unknown template/);
  });

  it("hält Lizenz, Versionen und das Muster der Addon-id gleich mit dem Repo", () => {
    expect(ADDON_ID.source).toBe(ADDON_ID_PATTERN);
    const shared = join(templatesDir(), "_shared");
    expect(readFileSync(join(shared, "LICENSE"), "utf8")).toBe(
      readFileSync(join(ROOT, "LICENSE"), "utf8"),
    );
    const root = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));
    const base = JSON.parse(readFileSync(join(shared, "package.base.json"), "utf8"));
    for (const [name, version] of Object.entries(base.devDependencies)) {
      if (!name.startsWith("@voltgate/")) expect(version, name).toBe(root.devDependencies[name]);
    }
    expect(packageVersion()).toBe(
      JSON.parse(readFileSync(join(ROOT, "packages/sdk/package.json"), "utf8")).version,
    );
  });
});
