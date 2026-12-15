// `voltgate-addon build`: Worker und Views bündeln, i18n und Sidecars kopieren, Ergebnis prüfen
import { assertPackageFiles, errorMessage, parseManifest } from "@voltgate/sdk/internal";
import { MANIFEST_FILE, type AddonManifest } from "@voltgate/sdk/schema";
import { build, type BuildOptions as EsbuildOptions, type Metafile } from "esbuild";
import { existsSync } from "node:fs";
import { cp, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, extname, join } from "node:path";
import { NOTICES_FILE, thirdPartyNotices } from "./notices.js";

/** Dateien, die unverändert ins Paket kommen (falls vorhanden); Lizenzhinweise siehe writeNotices */
const COPIED = ["i18n", "LICENSE", "README.md"];
const SOURCE_EXTENSIONS = [".ts", ".js", ".mts", ".mjs"];

export interface BuildOptions {
  /** Ordner mit voltgate-addon.json und src/ */
  dir: string;
  /** Zielordner, Standard `<dir>/dist` */
  out?: string;
  /** Version im gebauten Manifest (z. B. `1.0.0-dev.3` bei `voltgate-addon dev`) */
  version?: string;
}

/** Baut das Addon nach `out` und liefert den Ordner (installierbar als Ordner oder als ZIP) */
export async function buildAddon(options: BuildOptions): Promise<string> {
  const { dir, out = join(dir, "dist") } = options;
  const manifest = {
    ...(await readManifest(dir)),
    ...(options.version && { version: options.version }),
  };
  await rm(out, { recursive: true, force: true });
  await mkdir(out, { recursive: true });
  const inputs = await bundleAll(dir, out, manifest);
  await copyStatic(dir, out, manifest);
  await writeNotices(dir, out, manifest.id, inputs);
  await writeFile(join(out, MANIFEST_FILE), `${JSON.stringify(manifest, null, 2)}\n`);
  assertPackageFiles(manifest, await listFiles(out));
  return out;
}

/** Worker und Views; liefert alle gebündelten Eingabedateien (für die Lizenzhinweise) */
async function bundleAll(dir: string, out: string, manifest: AddonManifest): Promise<string[]> {
  const metafiles: Metafile[] = [];
  if (manifest.worker) metafiles.push(await bundleWorker(dir, out, manifest.worker));
  const modules = [...new Set((manifest.views ?? []).map((view) => view.module))];
  metafiles.push(...(await bundleViews(dir, out, modules)));
  return metafiles.flatMap((metafile) => Object.keys(metafile.inputs));
}

/**
 * Hinweise zu gebündelten Fremdpaketen; eine eigene THIRD_PARTY_NOTICES.md des Addons steht davor
 */
async function writeNotices(dir: string, out: string, id: string, inputs: string[]) {
  const generated = await thirdPartyNotices(id, inputs);
  const own = existsSync(join(dir, NOTICES_FILE))
    ? await readFile(join(dir, NOTICES_FILE), "utf8")
    : null;
  const text = [own?.trim(), generated].filter(Boolean).join("\n\n");
  if (text) await writeFile(join(out, NOTICES_FILE), `${text.trim()}\n`);
}

export async function readManifest(dir: string): Promise<AddonManifest> {
  const path = join(dir, MANIFEST_FILE);
  let raw: unknown;
  try {
    raw = JSON.parse(await readFile(path, "utf8"));
  } catch (err) {
    throw new Error(`${path} not readable: ${errorMessage(err)}`, { cause: err });
  }
  return parseManifest(raw);
}

/** Quelle zu einer Ausgabedatei: `worker.mjs` → `src/worker.ts` (bzw. .js, .mts, .mjs) */
function sourceOf(dir: string, output: string): string {
  const base = output.replace(/\.m?js$/, "");
  const found = SOURCE_EXTENSIONS.map((ext) => join(dir, "src", base + ext)).find((p) =>
    existsSync(p),
  );
  if (!found) throw new Error(`No source for ${output} (expected src/${base}.ts)`);
  return found;
}

async function bundleWorker(dir: string, out: string, worker: string): Promise<Metafile> {
  const result = await build({
    entryPoints: [sourceOf(dir, worker)],
    outfile: join(out, worker),
    bundle: true,
    platform: "node",
    target: "node26",
    format: "esm",
    conditions: ["source"],
    legalComments: "eof",
    logLevel: "warning",
    metafile: true,
  });
  return result.metafile;
}

/**
 * Views laden `lit`, `@voltgate/ui` und `@voltgate/sdk/view` über die Import Map der Shell. Alle Views eines
 * Addons entstehen in einem Build mit Code-Splitting: gemeinsamer Code (z. B. ein Element, das zwei
 * Views nutzen) liegt in einem Chunk und wird nur einmal geladen und definiert.
 */
async function bundleViews(dir: string, out: string, modules: string[]): Promise<Metafile[]> {
  const metafiles: Metafile[] = [];
  for (const extension of [".js", ".mjs"]) {
    const group = modules.filter((module) => extname(module) === extension);
    if (group.length > 0) metafiles.push(await bundleViewGroup(dir, out, group, extension));
  }
  return metafiles;
}

async function bundleViewGroup(dir: string, out: string, modules: string[], extension: string) {
  const result = await build({
    entryPoints: modules.map((module) => ({
      in: sourceOf(dir, module),
      out: module.slice(0, -extension.length),
    })),
    outdir: out,
    outExtension: { ".js": extension },
    splitting: true,
    chunkNames: "views/chunks/[name]-[hash]",
    ...VIEW_OPTIONS,
  });
  return result.metafile;
}

const VIEW_OPTIONS = {
  bundle: true,
  platform: "browser",
  target: "es2023",
  format: "esm",
  conditions: ["source"],
  external: ["lit", "lit/*", "@voltgate/ui", "@voltgate/sdk/view"],
  minify: true,
  legalComments: "eof",
  logLevel: "warning",
  metafile: true,
} satisfies EsbuildOptions;

/** i18n, Lizenzen und vorgebaute Sidecars (`process.bin`) */
async function copyStatic(dir: string, out: string, manifest: AddonManifest): Promise<void> {
  const bins = Object.values(manifest.process?.bin ?? {});
  for (const name of [...COPIED, ...bins]) {
    const source = join(dir, name);
    if (!existsSync(source)) continue;
    await mkdir(dirname(join(out, name)), { recursive: true });
    await cp(source, join(out, name), { recursive: true });
  }
}

export async function listFiles(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { recursive: true, withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile())
    .map((entry) =>
      join(entry.parentPath, entry.name)
        .slice(dir.length + 1)
        .split("\\")
        .join("/"),
    );
}
