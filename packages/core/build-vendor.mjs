// Geteilte Module der Import Map nach dist/vendor: lit (alle Einstiegspunkte, gemeinsame Chunks),
// @voltgate/ui und @voltgate/sdk/view (beide mit `lit` als externem Modul)
import { build } from "esbuild";
import { existsSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";

const here = import.meta.dirname;
const root = resolve(here, "../..");
const require = createRequire(import.meta.url);

const COMMON = {
  bundle: true,
  format: "esm",
  platform: "browser",
  target: "es2023",
  minify: true,
  legalComments: "eof",
  logLevel: "warning",
};

/** Alle öffentlichen Module von lit, damit `lit/<pfad>.js` über das Präfix `lit/` auflöst */
function litEntries(litDir) {
  const js = (dir) =>
    readdirSync(join(litDir, dir))
      .filter((name) => name.endsWith(".js") && name !== "polyfill-support.js")
      .map((name) => join(litDir, dir, name));
  return [...js("."), ...js("decorators"), ...js("directives")];
}

/** Paketverzeichnis von lit (`lit/package.json` ist nicht exportiert) */
function litPackageDir() {
  let dir = dirname(require.resolve("lit"));
  while (!existsSync(join(dir, "package.json"))) dir = dirname(dir);
  return dir;
}

async function buildLit(out) {
  const litDir = litPackageDir();
  await build({
    ...COMMON,
    entryPoints: litEntries(litDir),
    outdir: join(out, "lit"),
    outbase: litDir,
    splitting: true,
    chunkNames: "chunks/[name]-[hash]",
  });
}

async function buildShared(out) {
  const shared = { ...COMMON, conditions: ["source"], external: ["lit", "lit/*"] };
  await build({
    ...shared,
    entryPoints: [join(root, "packages/ui/src/index.ts")],
    outfile: join(out, "voltgate-ui.js"),
  });
  await build({
    ...shared,
    entryPoints: [join(root, "packages/sdk/src/view.ts")],
    outfile: join(out, "voltgate-sdk-view.js"),
  });
}

/** Baut alle geteilten Module nach `out` */
export async function buildVendor(out) {
  await buildLit(out);
  await buildShared(out);
}
