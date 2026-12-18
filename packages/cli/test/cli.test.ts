import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { unzipSync } from "fflate";
import { createHash } from "node:crypto";
import { parse } from "yaml";
import { parseArgs } from "../src/cli.js";
import { buildAddon, devVersion, packAddon, validateAddon } from "../src/index.js";
import { assertEngines } from "../src/validate.js";
import { PLATFORM_API_VERSION } from "@voltgate/sdk/internal";
import type { AddonManifest } from "@voltgate/sdk/schema";

const here = fileURLToPath(new URL(".", import.meta.url));
const HELLO = resolve(here, "../../../addons/hello-worker");

/** Kopie im Repo, damit `@voltgate/sdk` über node_modules auflösbar bleibt */
function copyHello(): string {
  const base = resolve(here, "../../../node_modules/.cache");
  mkdirSync(base, { recursive: true });
  const dir = mkdtempSync(join(base, "voltgate-cli-"));
  for (const name of ["voltgate-addon.json", "src", "i18n"])
    cpSync(join(HELLO, name), join(dir, name), { recursive: true });
  return dir;
}

describe("voltgate-addon", () => {
  it("liest Befehl, Ordner und --out", () => {
    expect(parseArgs(["build", "a", "--out", "b"])).toMatchObject({
      command: "build",
      dir: resolve("a"),
      out: resolve("b"),
    });
    expect(() => parseArgs(["publish"])).toThrow(/Usage/);
    expect(() => parseArgs(["validate", "--out", "x"])).toThrow(/Unknown option --out/);
    expect(parseArgs(["dev", "--port", "0", "--no-simulator"])).toMatchObject({
      command: "dev",
      port: 0,
      simulator: false,
    });
    expect(() => parseArgs(["dev", "--port", "x"])).toThrow(/Invalid port/);
    expect(parseArgs(["pack", "--url", "https://x/a.zip"])).toMatchObject({
      url: "https://x/a.zip",
    });
  });

  it("zählt Dev-Versionen hoch, auch bei Vorabversionen", () => {
    expect(devVersion("1.2.0", 3)).toBe("1.2.0-dev.3");
    expect(devVersion("1.2.0-beta.1", 2)).toBe("1.2.0-beta.1.dev.2");
  });

  it("baut Worker, kopiert i18n und validiert das Ergebnis", async () => {
    const dir = copyHello();
    const out = await buildAddon({ dir });
    expect(existsSync(join(out, "worker.mjs"))).toBe(true);
    expect(existsSync(join(out, "i18n/de.json"))).toBe(true);
    expect((await validateAddon(out)).id).toBe("hello-worker");
  });

  it("packt die ZIP mit LICENSE und Lizenzhinweisen und nennt den Katalog-Eintrag", async () => {
    const dir = copyHello();
    await expect(packAddon({ dir })).rejects.toThrow(/LICENSE missing/);
    writeFileSync(join(dir, "LICENSE"), "Apache License 2.0\n");
    writeFileSync(
      join(dir, "package.json"),
      JSON.stringify({ repository: "git+https://github.com/me/hello.git" }),
    );
    const result = await packAddon({ dir });
    const zip = readFileSync(result.zip);
    expect(result.zip).toBe(join(dir, "release/hello-worker-1.0.0.zip"));
    expect(result.sha256).toBe(createHash("sha256").update(zip).digest("hex"));
    const files = unzipSync(zip);
    expect(Object.keys(files)).toEqual(
      expect.arrayContaining(["LICENSE", "THIRD_PARTY_NOTICES.md", "worker.mjs"]),
    );
    expect(new TextDecoder().decode(files["THIRD_PARTY_NOTICES.md"])).toContain("## typebox");
    expect(parse(result.yaml)).toEqual({
      ...{ id: "hello-worker", tier: "community", license: "Apache-2.0" },
      homepage: "https://github.com/me/hello",
      channels: {
        stable: {
          version: "1.0.0",
          url: "https://github.com/me/hello/releases/download/v1.0.0/hello-worker-1.0.0.zip",
          sha256: result.sha256,
        },
      },
    });
    expect(readFileSync(result.entryFile, "utf8")).toBe(result.yaml);
    expect(result.entryFile).toBe(join(dir, "release/hello-worker.yaml"));
    expect(result.warnings).toEqual(["RELEASES.md has no section for 1.0.0"]);
    // Gleiche Quellen ergeben dieselbe Prüfsumme
    expect((await packAddon({ dir })).sha256).toBe(result.sha256);
  });

  it("übernimmt Datum und Abschnitt aus RELEASES.md, aber nie added", async () => {
    const dir = copyHello();
    writeFileSync(join(dir, "LICENSE"), "Apache License 2.0\n");
    const long = "x".repeat(5000);
    const notes = `# Releases\n\n## 1.0.0 (2026-12-18)\n\n- Erste Version\n${long}\n\n## 0.9.0\n`;
    writeFileSync(join(dir, "RELEASES.md"), notes);
    const result = await packAddon({ dir });
    const entry = parse(result.yaml) as { added?: string; channels: { stable: object } };
    expect(entry.added).toBeUndefined();
    expect(entry.channels.stable).toMatchObject({ published: "2026-12-18" });
    const text = (entry.channels.stable as { notes: string }).notes;
    expect(text.startsWith("- Erste Version\nxxx")).toBe(true);
    expect(text).toHaveLength(4000);
    expect(text.endsWith("…")).toBe(true);
    expect(result.warnings).toEqual([]);
  });

  it("nennt den Pfad eines Manifestfehlers und fehlende Dateien", async () => {
    const dir = copyHello();
    const path = join(dir, "voltgate-addon.json");
    const manifest = JSON.parse(readFileSync(path, "utf8"));
    manifest.settings.fields[2].type = "colour";
    writeFileSync(path, JSON.stringify(manifest));
    await expect(buildAddon({ dir })).rejects.toMatchObject({
      details: { field: "settings.fields[2].type" },
    });
    await expect(validateAddon(dir)).rejects.toMatchObject({ code: "manifest-invalid" });
  });

  it("meldet Fehler in devices[].replaces", async () => {
    const dir = copyHello();
    const path = join(dir, "voltgate-addon.json");
    const manifest = JSON.parse(readFileSync(path, "utf8"));
    const plug = manifest.devices.findIndex((def: { type: string }) => def.type === "hello-plug");
    manifest.devices[plug].replaces[0].provides = ["battery@1"];
    writeFileSync(path, JSON.stringify(manifest));
    await expect(validateAddon(dir)).rejects.toMatchObject({
      code: "manifest-invalid",
      details: { field: `devices[${plug}].replaces[0].provides` },
    });
  });

  it("verlangt, dass engines.voltgate die API-Version des SDK enthält", async () => {
    const manifest = (range: string) => ({ engines: { voltgate: range } }) as AddonManifest;
    expect(() => assertEngines(manifest("^1.0.0-beta"), "1.0.0-beta.19")).not.toThrow();
    expect(() => assertEngines(manifest(">=1.0.0-beta.20"), "1.0.0-beta.19")).toThrow(
      "built against 1.0.0-beta.19, engines.voltgate allows >=1.0.0-beta.20",
    );
    const dir = copyHello();
    const path = join(dir, "voltgate-addon.json");
    const hello = JSON.parse(readFileSync(path, "utf8"));
    writeFileSync(path, JSON.stringify({ ...hello, engines: { voltgate: "^2.0.0" } }));
    await expect(validateAddon(await buildAddon({ dir }))).rejects.toMatchObject({
      code: "engines-mismatch",
      details: { field: "engines.voltgate", api: PLATFORM_API_VERSION, range: "^2.0.0" },
    });
  });
});
