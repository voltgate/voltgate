// Bündelt die CLI (dist/voltgate-addon.mjs) und ihre Programmierschnittstelle (dist/index.mjs).
// Abhängigkeiten aus node_modules (esbuild, fflate, yaml, @voltgate/sdk) bleiben extern.
import { build } from "esbuild";
import { chmod } from "node:fs/promises";
import { resolve } from "node:path";

const here = import.meta.dirname;
const COMMON = {
  platform: "node",
  target: "node26",
  format: "esm",
  bundle: true,
  packages: "external",
  logLevel: "warning",
};

try {
  const cli = resolve(here, "dist/voltgate-addon.mjs");
  await build({
    ...COMMON,
    entryPoints: [resolve(here, "src/main.ts")],
    outfile: cli,
    banner: { js: "#!/usr/bin/env node" },
  });
  await chmod(cli, 0o755);
  await build({
    ...COMMON,
    entryPoints: [resolve(here, "src/index.ts")],
    outfile: resolve(here, "dist/index.mjs"),
  });
} catch (err) {
  process.stderr.write(
    `Build der CLI fehlgeschlagen: ${err instanceof Error ? err.message : err}\n`,
  );
  process.exit(1);
}
