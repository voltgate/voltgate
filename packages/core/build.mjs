// Bündelt den Core als ein Node-Modul (dist/main.mjs) und legt die gebaute Shell (dist/public),
// die geteilten Module der Import Map (dist/vendor) und die mitgelieferten Addons (dist/addons,
// gebaut mit der CLI aus packages/cli/dist) daneben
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

// Mitgelieferte Addons; `enabled` nennt die, die bei der ersten Installation aktiv sind.
// `shelly` ist aktiv, weil nur ein laufendes Addon mDNS-Treffer erkennen kann (Inbox)
const BUNDLED = {
  addons: [
    ...["simulator", "shelly", "tapo", "goe", "lg-ess", "tibber"],
    ...["forecast-solar", "notify"],
    ...["strategy-tariff", "strategy-battery", "strategy-plan"],
    ...["view-overview", "view-consumers", "view-site", "view-history"],
  ],
  enabled: ["shelly", "view-overview", "view-consumers", "view-site", "view-history"],
};

async function buildBundledAddons() {
  const cli = resolve(root, "packages/cli/dist/voltgate-addon.mjs");
  if (!existsSync(cli)) throw new Error(`${cli} fehlt, zuerst npm run build -w @voltgate/cli`);
  const target = resolve(here, "dist/addons");
  await rm(target, { recursive: true, force: true });
  await mkdir(target, { recursive: true });
  for (const id of BUNDLED.addons) {
    const args = [cli, "build", resolve(root, "addons", id), "--out", resolve(target, id)];
    execFileSync(process.execPath, args, { cwd: root, stdio: "inherit" });
  }
  await writeFile(resolve(target, "bundled.json"), JSON.stringify({ enabled: BUNDLED.enabled }));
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
