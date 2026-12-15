// Bündelt den Generator (dist/create-addon.mjs) und seine Programmierschnittstelle (dist/index.mjs)
// ohne Laufzeit-Abhängigkeiten; die Vorlagen liegen unverändert in templates/
import { build } from "esbuild";
import { chmod } from "node:fs/promises";
import { resolve } from "node:path";

const here = import.meta.dirname;
const COMMON = {
  platform: "node",
  target: "node26",
  format: "esm",
  bundle: true,
  conditions: ["source"],
  logLevel: "warning",
};

try {
  const bin = resolve(here, "dist/create-addon.mjs");
  await build({
    ...COMMON,
    entryPoints: [resolve(here, "src/main.ts")],
    outfile: bin,
    banner: { js: "#!/usr/bin/env node" },
  });
  await chmod(bin, 0o755);
  await build({
    ...COMMON,
    entryPoints: [resolve(here, "src/index.ts")],
    outfile: resolve(here, "dist/index.mjs"),
  });
} catch (err) {
  process.stderr.write(
    `Build von create-addon fehlgeschlagen: ${err instanceof Error ? err.message : err}\n`,
  );
  process.exit(1);
}
