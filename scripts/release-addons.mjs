#!/usr/bin/env node
// Offizielle Addons für den Katalog: packt jedes Addon, dessen Version noch nicht im Katalog steht,
// mit `packAddon` der CLI als dist/addons/<id>-<version>.zip und schreibt bzw. aktualisiert
// ../voltgate-catalog/addons/<id>.yaml (Vorabversionen im Kanal beta, sonst stable).
// Hochladen der ZIPs als Release-Assets und der Commit im Katalog-Repo bleiben manuell.
// Aufruf: node scripts/release-addons.mjs [--catalog ../voltgate-catalog] [--out dist/addons]
//         [--base-url https://…/releases/download] [--only id,id]
import { REPOSITORY_URL } from "@voltgate/sdk/internal";
import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { parse, stringify } from "yaml";

const ROOT = resolve(import.meta.dirname, "..");
const CLI = resolve(ROOT, "packages/cli/dist/index.mjs");
/** Nur Testfixture, wird nicht ausgeliefert */
const EXCLUDED = new Set(["hello-worker"]);

const { values } = parseArgs({
  options: {
    catalog: { type: "string", default: resolve(ROOT, "../voltgate-catalog") },
    out: { type: "string", default: resolve(ROOT, "dist/addons") },
    "base-url": { type: "string", default: `${REPOSITORY_URL}/releases/download` },
    only: { type: "string" },
  },
});

/** Ordner unter addons/ mit voltgate-addon.json, ohne Testfixtures */
async function officialAddons() {
  const only = values.only ? new Set(values.only.split(",")) : null;
  const dirs = await readdir(resolve(ROOT, "addons"), { withFileTypes: true });
  return dirs
    .filter((d) => d.isDirectory() && !EXCLUDED.has(d.name) && (!only || only.has(d.name)))
    .filter((d) => existsSync(resolve(ROOT, "addons", d.name, "voltgate-addon.json")))
    .map((d) => d.name)
    .sort();
}

async function readJson(path) {
  return JSON.parse(await readFile(path, "utf8"));
}

/** Bisheriger Eintrag oder ein neuer aus Manifest und package.json des Repos */
async function entryOf(id, manifest) {
  const file = join(values.catalog, "addons", `${id}.yaml`);
  if (existsSync(file)) return parse(await readFile(file, "utf8"));
  const homepage = `${REPOSITORY_URL}/tree/main/addons/${id}`;
  return { id, tier: "official", homepage, license: manifest.license, channels: {} };
}

/** Ein Addon: überspringen, wenn die Version schon im Kanal steht, sonst bauen und eintragen */
async function release(packAddon, id) {
  const dir = resolve(ROOT, "addons", id);
  const manifest = await readJson(join(dir, "voltgate-addon.json"));
  const { version } = manifest;
  const channel = version.includes("-") ? "beta" : "stable";
  const entry = await entryOf(id, manifest);
  if (entry.channels?.[channel]?.version === version) return `= ${id} ${version} (${channel})`;
  const name = `${id}-${version}.zip`;
  const url = `${values["base-url"]}/${id}-v${version}/${name}`;
  const license = resolve(ROOT, "LICENSE");
  const packed = await packAddon({ dir, out: values.out, url, license, homepage: entry.homepage });
  entry.license = manifest.license;
  entry.channels = { ...entry.channels, [channel]: packed.entry.channels[channel] };
  await writeFile(join(values.catalog, "addons", `${id}.yaml`), stringify(entry));
  return `+ ${id} ${version} (${channel}) → ${name}`;
}

async function main() {
  if (!existsSync(CLI)) throw new Error(`${CLI} fehlt, zuerst npm run build`);
  if (!existsSync(join(values.catalog, "addons"))) {
    throw new Error(`${values.catalog}/addons fehlt (Katalog-Repo neben voltgate?)`);
  }
  await mkdir(values.out, { recursive: true });
  const { packAddon } = await import(pathToFileURL(CLI).href);
  const lines = [];
  for (const id of await officialAddons()) lines.push(await release(packAddon, id));
  lines.push(
    "",
    `ZIPs in ${values.out}: als Release-Assets <id>-v<version> hochladen,`,
    `dann die Einträge in ${values.catalog}/addons prüfen (npm run check) und committen.`,
  );
  process.stdout.write(`${lines.join("\n")}\n`);
}

try {
  await main();
} catch (err) {
  process.stderr.write(
    `release-addons fehlgeschlagen: ${err instanceof Error ? err.message : err}\n`,
  );
  process.exitCode = 1;
}
