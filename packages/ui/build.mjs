// Bündelt @voltgate/ui als ES-Modul (dist/index.js) mit `lit` als externem Modul (Import Map der Shell)
import { build } from "esbuild";
import { resolve } from "node:path";

try {
  await build({
    entryPoints: [resolve(import.meta.dirname, "src/index.ts")],
    outfile: resolve(import.meta.dirname, "dist/index.js"),
    bundle: true,
    format: "esm",
    platform: "browser",
    target: "es2023",
    external: ["lit", "lit/*"],
    // SDK aus den Quellen (ohne vorherigen SDK-Build)
    conditions: ["source"],
    minify: true,
    sourcemap: true,
    logLevel: "warning",
  });
} catch (err) {
  process.stderr.write(
    `Build von @voltgate/ui fehlgeschlagen: ${err instanceof Error ? err.message : err}\n`,
  );
  process.exit(1);
}
