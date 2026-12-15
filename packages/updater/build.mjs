// Bündelt den Root-Updater als ein Node-Modul (dist/updater.mjs) für /opt/voltgate/updater/
import { build } from "esbuild";
import { resolve } from "node:path";

try {
  await build({
    entryPoints: [resolve(import.meta.dirname, "src/main.ts")],
    outfile: resolve(import.meta.dirname, "dist/updater.mjs"),
    platform: "node",
    target: "node26",
    format: "esm",
    bundle: true,
    conditions: ["source"],
    legalComments: "eof",
    banner: { js: "/*! voltgate updater - Apache-2.0 */" },
    logLevel: "warning",
  });
} catch (err) {
  process.stderr.write(
    `Build des Updaters fehlgeschlagen: ${err instanceof Error ? err.message : err}\n`,
  );
  process.exit(1);
}
