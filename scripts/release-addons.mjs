#!/usr/bin/env node
// Offizielle Addons des Core-Repos (Views, Strategien, Simulator) für den Katalog: `releaseAddons` der CLI
// packt jedes Addon, dessen Version noch nicht im Katalog steht, nach dist/addons/<id>-<version>.zip und
// schreibt bzw. ergänzt ../voltgate-catalog/addons/<id>.yaml. Die Hersteller-Addons liegen in
// ../voltgate-addons (`npm run release` dort). Hochladen bleibt manuell, und zwar immer mit
// `--latest=false`, damit `releases/latest` das Core-Release bleibt (Self-Update).
// Aufruf: node scripts/release-addons.mjs [--catalog ../voltgate-catalog] [--out dist/addons] [--only id,id]
import { REPOSITORY_URL } from "@voltgate/sdk/internal";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

const ROOT = resolve(import.meta.dirname, "..");
const CLI = resolve(ROOT, "packages/cli/dist/index.mjs");
/** Nur Testfixture, wird nicht ausgeliefert */
const EXCLUDED = ["hello-worker"];

const { values } = parseArgs({
  options: {
    catalog: { type: "string", default: resolve(ROOT, "../voltgate-catalog") },
    out: { type: "string", default: resolve(ROOT, "dist/addons") },
    only: { type: "string" },
  },
});

async function main() {
  if (!existsSync(CLI)) throw new Error(`${CLI} fehlt, zuerst npm run build`);
  const { describeReleases, releaseAddons } = await import(pathToFileURL(CLI).href);
  const results = await releaseAddons({
    ...{ addonsDir: resolve(ROOT, "addons"), catalog: values.catalog, out: values.out },
    baseUrl: `${REPOSITORY_URL}/releases/download`,
    homepage: `${REPOSITORY_URL}/tree/main/addons/{id}`,
    ...{ license: resolve(ROOT, "LICENSE"), tier: "official", exclude: EXCLUDED },
    ...(values.only && { only: values.only.split(",") }),
  });
  process.stdout.write(`${describeReleases(results, values.catalog)}\n`);
}

try {
  await main();
} catch (err) {
  process.stderr.write(
    `release-addons fehlgeschlagen: ${err instanceof Error ? err.message : err}\n`,
  );
  process.exitCode = 1;
}
