// API-Snapshots in api/: OpenAPI, AsyncAPI, Addon-RPC, Import Map und SDK-Typen; `check` vergleicht, `update` schreibt
import { build } from "esbuild";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { rawPlugin } from "./lib/esbuild-raw.mjs";

export const ROOT = resolve(import.meta.dirname, "..");
const FILES = ["openapi.json", "asyncapi.json", "rpc.json", "import-map.json", "sdk.d.ts"];
const VERSION_RE = /(PLATFORM_API_VERSION = ")(\d+\.\d+\.\d+)(?:-beta\.(\d+))?(")/;

/** Erzeugt alle Snapshots als Text; `extraRoutes` nur für Tests */
export async function generateSnapshots({ root = ROOT, extraRoutes = [] } = {}) {
  const docs = await loadApiDocuments(root, extraRoutes);
  return {
    "openapi.json": json(docs.openapi),
    "asyncapi.json": json(docs.asyncapi),
    "rpc.json": json(docs.rpc),
    "import-map.json": json(docs.importMap),
    "sdk.d.ts": sdkTypes(root),
  };
}

async function loadApiDocuments(root, extraRoutes) {
  const dir = mkdtempSync(join(tmpdir(), "voltgate-api-"));
  try {
    const outfile = join(dir, "api-spec.mjs");
    await bundleSpec(root, outfile);
    const module = await import(pathToFileURL(outfile).href);
    return await module.apiDocuments(extraRoutes);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

async function bundleSpec(root, outfile) {
  await build({
    entryPoints: [join(root, "packages/core/src/api-spec.ts")],
    outfile,
    platform: "node",
    format: "esm",
    bundle: true,
    conditions: ["source"],
    plugins: [rawPlugin],
    define: { __VOLTGATE_VERSION__: '"0.0.0"' },
    banner: {
      js: 'import { createRequire as voltgateCreateRequire } from "node:module"; const require = voltgateCreateRequire(import.meta.url);',
    },
    logLevel: "error",
  });
}

/** Öffentliche Deklarationen von @voltgate/sdk (ohne internal/) in einer Datei */
function sdkTypes(root) {
  const out = mkdtempSync(join(tmpdir(), "voltgate-sdk-dts-"));
  try {
    const tsc = join(root, "node_modules/typescript/bin/tsc");
    const project = join(root, "packages/sdk/tsconfig.build.json");
    execFileSync(process.execPath, [tsc, "-p", project, "--emitDeclarationOnly", "--outDir", out], {
      stdio: "pipe",
    });
    return listDts(out)
      .filter((file) => !file.startsWith("internal/"))
      .map((file) => `// ── ${file} ──\n${readFileSync(join(out, file), "utf8")}`)
      .join("\n");
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
}

function listDts(dir, base = dir) {
  return readdirSync(dir)
    .sort()
    .flatMap((name) => {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) return listDts(path, base);
      return name.endsWith(".d.ts") ? [relative(base, path)] : [];
    });
}

function json(value) {
  return JSON.stringify(value, null, 2) + "\n";
}

/** Vergleich ohne `info.version` (die erhöht `update` selbst) */
function normalize(name, text) {
  if (!name.endsWith(".json") || text === undefined) return text;
  const value = JSON.parse(text);
  if (value?.info) delete value.info.version;
  return JSON.stringify(value);
}

async function readSnapshot(apiDir, name) {
  try {
    return await readFile(join(apiDir, name), "utf8");
  } catch (err) {
    if (err.code === "ENOENT") return undefined;
    throw err;
  }
}

/** Dateien, deren Inhalt (normalisiert) vom Snapshot abweicht */
export async function changedFiles(apiDir, generated) {
  const changed = [];
  for (const name of FILES) {
    const current = await readSnapshot(apiDir, name);
    if (normalize(name, current) !== normalize(name, generated[name])) changed.push(name);
  }
  return changed;
}

/** Unterschiede als Text (git diff), für die Ausgabe von `check` */
async function diffText(apiDir, generated, changed) {
  const dir = mkdtempSync(join(tmpdir(), "voltgate-api-diff-"));
  try {
    const parts = [];
    for (const name of changed) {
      await writeFile(join(dir, name), generated[name]);
      const old = join(apiDir, name);
      const result = spawnSync(
        "git",
        ["diff", "--no-index", "--no-color", "--", old, join(dir, name)],
        { encoding: "utf8" },
      );
      parts.push(result.stdout || `${name}: Snapshot fehlt oder git ist nicht verfügbar`);
    }
    return parts.join("\n");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export async function checkSnapshots({
  root = ROOT,
  apiDir = join(root, "api"),
  extraRoutes = [],
} = {}) {
  const generated = await generateSnapshots({ root, extraRoutes });
  const changed = await changedFiles(apiDir, generated);
  const diff = changed.length > 0 ? await diffText(apiDir, generated, changed) : "";
  return { ok: changed.length === 0, changed, diff };
}

/** Erhöht beta.N in project.ts; liefert die neue Version oder `undefined` nach der Beta-Phase */
export async function bumpBeta(projectFile) {
  const text = await readFile(projectFile, "utf8");
  const match = VERSION_RE.exec(text);
  if (!match) throw new Error(`PLATFORM_API_VERSION nicht gefunden in ${projectFile}`);
  if (match[3] === undefined) return undefined;
  const version = `${match[2]}-beta.${Number(match[3]) + 1}`;
  await writeFile(projectFile, text.replace(VERSION_RE, `$1${version}$4`));
  return version;
}

export async function updateSnapshots(options = {}) {
  const root = options.root ?? ROOT;
  const apiDir = options.apiDir ?? join(root, "api");
  const projectFile = options.projectFile ?? join(root, "packages/sdk/src/internal/project.ts");
  let generated = await generateSnapshots({ root, extraRoutes: options.extraRoutes });
  const changed = await changedFiles(apiDir, generated);
  // Der erste Snapshot ist keine Änderung der API
  const initial = !FILES.some((name) => existsSync(join(apiDir, name)));
  const version = changed.length > 0 && !initial ? await bumpBeta(projectFile) : undefined;
  if (version) generated = await generateSnapshots({ root, extraRoutes: options.extraRoutes });
  await mkdir(apiDir, { recursive: true });
  for (const name of FILES) await writeFile(join(apiDir, name), generated[name]);
  return { changed, version };
}

async function main(command) {
  if (command === "check") {
    const result = await checkSnapshots();
    if (result.ok) return;
    process.stderr.write(
      `${result.diff}\nAPI geändert (${result.changed.join(", ")}). Bewusst bestätigen mit: npm run api:update\n`,
    );
    process.exitCode = 1;
  } else if (command === "update") {
    const { changed, version } = await updateSnapshots();
    const bump = version ? `, PLATFORM_API_VERSION → ${version}` : "";
    process.stdout.write(
      changed.length
        ? `Snapshots aktualisiert: ${changed.join(", ")}${bump}\n`
        : "Keine API-Änderung\n",
    );
  } else throw new Error(`Unbekannter Befehl: ${command} (check|update)`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  try {
    await main(process.argv[2]);
  } catch (err) {
    process.stderr.write(
      `api-snapshot fehlgeschlagen: ${err instanceof Error ? err.stack : err}\n`,
    );
    process.exit(1);
  }
}
