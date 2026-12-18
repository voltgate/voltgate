// Bündelt den Core als ein Node-Modul (dist/main.mjs) und legt die gebaute Shell (dist/public),
// die geteilten Module der Import Map (dist/vendor) und die mitgelieferten Addons (dist/addons,
// gebaut mit der CLI aus packages/cli/dist) daneben. dist/dev-addons enthält dieselben Addons und den
// Simulator für Entwicklung, E2E und die Laufzeit von `voltgate-addon dev`; es kommt nicht ins .deb.
import { build } from "esbuild";
import { execFileSync } from "node:child_process";
import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { rawPlugin } from "../../scripts/lib/esbuild-raw.mjs";
import { buildVendor } from "./build-vendor.mjs";

const here = import.meta.dirname;
const root = resolve(here, "../..");
const pkg = JSON.parse(await readFile(resolve(root, "package.json"), "utf8"));

async function bundle() {
  await build({
    entryPoints: [resolve(here, "src/cli.ts")],
    outfile: resolve(here, "dist/main.mjs"),
    platform: "node",
    target: "node26",
    format: "esm",
    bundle: true,
    conditions: ["source"],
    plugins: [rawPlugin],
    define: { __VOLTGATE_VERSION__: JSON.stringify(pkg.version) },
    legalComments: "eof",
    banner: { js: BANNER },
    logLevel: "warning",
  });
}

// CommonJS-Abhängigkeiten (Fastify) rufen require() auf; im ESM-Bundle fehlt es sonst
const BANNER = [
  "/*! voltgate - Copyright 2026 Matthias Gasser - Apache-2.0. Third-party licenses: THIRD_PARTY_NOTICES.md */",
  'import { createRequire as __createRequire } from "node:module";',
  "const require = __createRequire(import.meta.url);",
].join("\n");

async function copyShell() {
  const shellDist = resolve(root, "packages/shell/dist");
  const target = resolve(here, "dist/public");
  await rm(target, { recursive: true, force: true });
  if (existsSync(shellDist)) await cp(shellDist, target, { recursive: true });
}

// Mitgelieferte Addons (.deb): Views aktiv, Strategien installiert und inaktiv. Hersteller- und
// Dienst-Addons liegen in ../voltgate-addons und kommen aus dem Marketplace. `devOnly` kommt nur nach
// dist/dev-addons (inaktiv; startet mit dem ersten Gerät).
const BUNDLED = {
  addons: [
    ...["view-overview", "view-history"],
    ...["strategy-tariff", "strategy-battery", "strategy-plan"],
  ],
  enabled: ["view-overview", "view-history"],
  devOnly: ["simulator"],
};

// Mitgelieferte Addons tragen die Version des Cores: Jedes Core-Update installiert sie neu (bundled.ts),
// und die neue URL /addons/<id>/<version>/ umgeht den Browser-Cache (→ ADR-010)
async function buildAddon(id, out) {
  const cli = resolve(root, "packages/cli/dist/voltgate-addon.mjs");
  if (!existsSync(cli)) throw new Error(`${cli} fehlt, zuerst npm run build -w @voltgate/cli`);
  const args = [cli, "build", resolve(root, "addons", id), "--out", resolve(out, id)];
  execFileSync(process.execPath, args, { cwd: root, stdio: "inherit" });
  const manifestPath = resolve(out, id, "voltgate-addon.json");
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  await writeFile(
    manifestPath,
    `${JSON.stringify({ ...manifest, version: pkg.version }, null, 2)}\n`,
  );
}

async function buildBundledAddons() {
  const target = resolve(here, "dist/addons");
  const dev = resolve(here, "dist/dev-addons");
  await rm(target, { recursive: true, force: true });
  await rm(dev, { recursive: true, force: true });
  await mkdir(target, { recursive: true });
  for (const id of BUNDLED.addons) await buildAddon(id, target);
  await writeFile(resolve(target, "bundled.json"), JSON.stringify({ enabled: BUNDLED.enabled }));
  await cp(target, dev, { recursive: true });
  for (const id of BUNDLED.devOnly) await buildAddon(id, dev);
}

try {
  await bundle();
  await copyShell();
  await rm(resolve(here, "dist/vendor"), { recursive: true, force: true });
  await buildVendor(resolve(here, "dist/vendor"));
  await buildBundledAddons();
} catch (err) {
  process.stderr.write(
    `Build des Cores fehlgeschlagen: ${err instanceof Error ? err.message : err}\n`,
  );
  process.exit(1);
}
