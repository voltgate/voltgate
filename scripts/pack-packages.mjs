#!/usr/bin/env node
// Pakete für npm: @voltgate/sdk, @voltgate/cli, @voltgate/ui und @voltgate/create-addon als Tarballs
// nach dist/npm/.
// Jedes Paket wird in dist/npm/stage/<name>/ zusammengestellt: nur die Einträge aus `files`, LICENSE
// des Repos und ein package.json ohne `private`, Skripte und die Exportbedingung `source` (die zeigt
// im Repo auf src/, das nicht im Paket liegt); Workspace-Abhängigkeiten `*` werden zu `^<version>`.
// Veröffentlicht wird erst, wenn der Scope feststeht (Plan 3).
// Aufruf: node scripts/pack-packages.mjs [--out dist/npm] [--only sdk,cli,ui] [--dry-run]
//         (vorher npm run build; `--only` nennt Ordner unter packages/, z. B. für `sdk:pack` in voltgate-addons)
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import { parseArgs } from "node:util";

const ROOT = resolve(import.meta.dirname, "..");
export const PACKAGES = ["packages/sdk", "packages/cli", "packages/ui", "packages/create-addon"];
const DROPPED = ["private", "scripts", "devDependencies"];

/** exports ohne `source`, rekursiv */
export function withoutSource(value) {
  if (typeof value !== "object" || value === null) return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key]) => key !== "source")
      .map(([key, child]) => [key, withoutSource(child)]),
  );
}

/** package.json, wie es im Tarball steht */
export function publishManifest(pkg, versions) {
  const out = Object.fromEntries(Object.entries(pkg).filter(([key]) => !DROPPED.includes(key)));
  if (out.exports) out.exports = withoutSource(out.exports);
  for (const field of ["dependencies", "peerDependencies"]) {
    if (!out[field]) continue;
    out[field] = Object.fromEntries(
      Object.entries(out[field]).map(([name, spec]) => [
        name,
        spec === "*" && versions[name] ? `^${versions[name]}` : spec,
      ]),
    );
  }
  return out;
}

async function readPackage(dir) {
  return JSON.parse(await readFile(join(ROOT, dir, "package.json"), "utf8"));
}

/** Stellt ein Paket zusammen; fehlt ein Eintrag aus `files`, fehlt der Build */
async function stage(dir, pkg, versions, stageDir) {
  await rm(stageDir, { recursive: true, force: true });
  await mkdir(stageDir, { recursive: true });
  for (const entry of pkg.files ?? []) {
    const source = join(ROOT, dir, entry);
    if (!existsSync(source)) throw new Error(`${source} fehlt, zuerst npm run build`);
    await cp(source, join(stageDir, entry), { recursive: true });
  }
  await cp(join(ROOT, "LICENSE"), join(stageDir, "LICENSE"));
  const manifest = publishManifest(pkg, versions);
  await writeFile(join(stageDir, "package.json"), `${JSON.stringify(manifest, null, 2)}\n`);
}

/** `npm pack` im zusammengestellten Ordner; liefert Name, Datei und Inhalt */
function npmPack(stageDir, out, dryRun) {
  const args = ["pack", "--json", "--ignore-scripts", "--pack-destination", out];
  if (dryRun) args.push("--dry-run");
  const [result] = JSON.parse(execFileSync("npm", args, { cwd: stageDir, encoding: "utf8" }));
  return {
    name: result.name,
    file: join(out, result.filename),
    files: result.files.map((f) => f.path),
  };
}

/** Ordner aus PACKAGES; `only` nennt Ordnernamen (`sdk`, `cli`, …), unbekannte sind ein Fehler */
export function selectPackages(only) {
  if (!only) return PACKAGES;
  const unknown = only.filter((name) => !PACKAGES.includes(`packages/${name}`));
  if (unknown.length > 0) throw new Error(`Unbekannte Pakete: ${unknown.join(", ")}`);
  return PACKAGES.filter((dir) => only.includes(basename(dir)));
}

export async function packPackages({ out = join(ROOT, "dist/npm"), dryRun = false, only } = {}) {
  // Versionen aller Pakete, damit `*` auch bei `only` zu `^<version>` wird
  const packages = await Promise.all(
    PACKAGES.map(async (dir) => ({ dir, pkg: await readPackage(dir) })),
  );
  const versions = Object.fromEntries(packages.map(({ pkg }) => [pkg.name, pkg.version]));
  const selected = selectPackages(only);
  await mkdir(out, { recursive: true });
  const results = [];
  for (const { dir, pkg } of packages.filter(({ dir }) => selected.includes(dir))) {
    const stageDir = join(out, "stage", basename(dir));
    await stage(dir, pkg, versions, stageDir);
    results.push(npmPack(stageDir, out, dryRun));
  }
  return results;
}

if (import.meta.main) {
  try {
    const { values } = parseArgs({
      options: {
        out: { type: "string" },
        only: { type: "string" },
        "dry-run": { type: "boolean", default: false },
      },
    });
    const out = values.out && resolve(values.out);
    const only = values.only?.split(",").map((name) => name.trim());
    for (const result of await packPackages({ out, dryRun: values["dry-run"], only })) {
      process.stdout.write(`${result.name}: ${result.file} (${result.files.length} Dateien)\n`);
    }
  } catch (err) {
    process.stderr.write(
      `pack-packages fehlgeschlagen: ${err instanceof Error ? err.message : err}\n`,
    );
    process.exitCode = 1;
  }
}
