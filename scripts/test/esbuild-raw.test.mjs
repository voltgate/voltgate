import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build } from "esbuild";
import { afterEach, describe, expect, it } from "vitest";
import { rawPlugin } from "../lib/esbuild-raw.mjs";

let dir;

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

/** Bündelt einen Einstieg mit `?raw`-Import im Temp-Ordner und liefert das Bundle als Text */
async function bundleRaw() {
  dir = mkdtempSync(join(tmpdir(), "esbuild-raw-"));
  writeFileSync(join(dir, "x.sql"), "SELECT 42;\n");
  writeFileSync(join(dir, "entry.js"), 'import text from "./x.sql?raw";\nexport default text;\n');
  const result = await build({
    absWorkingDir: dir,
    entryPoints: ["entry.js"],
    bundle: true,
    format: "esm",
    write: false,
    plugins: [rawPlugin],
  });
  return result.outputFiles[0].text;
}

describe("rawPlugin", () => {
  it("liefert den Dateiinhalt als Text mit relativem Pfad im Kommentar", async () => {
    const bundle = await bundleRaw();
    expect(bundle).toContain("SELECT 42;");
    expect(bundle).toContain("raw:x.sql");
    expect(bundle).not.toContain(dir);
  });
});
