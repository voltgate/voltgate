// Lesen und Prüfen eines Addon-Pakets (ZIP oder Ordner mit voltgate-addon.json)
import {
  assertPackageFiles,
  errorMessage,
  HttpError,
  isSafeRelativePath,
  parseManifest,
} from "@voltgate/sdk/internal";
import { MANIFEST_FILE, type AddonManifest } from "@voltgate/sdk/schema";
import { strFromU8, unzipSync, type UnzipFileInfo } from "fflate";
import { readdir, readFile } from "node:fs/promises";
import { join, relative } from "node:path";
import { AddonError } from "./errors.js";

export interface PackageLimits {
  maxBytes: number;
  maxFiles: number;
}

/** Grenzen eines Pakets: entpackt 20 MB und 1000 Dateien */
export const DEFAULT_LIMITS: PackageLimits = { maxBytes: 20 * 1024 * 1024, maxFiles: 1000 };

export interface AddonPackage {
  manifest: AddonManifest;
  files: Map<string, Uint8Array>;
}

export function readAddonZip(buffer: Uint8Array, limits = DEFAULT_LIMITS): AddonPackage {
  return toPackage(stripCommonRoot(unzip(buffer, limits)));
}

/** Liest einen Ordner (z. B. `dist/` eines Addons oder ein mitgeliefertes Addon) */
export async function readAddonDir(dir: string, limits = DEFAULT_LIMITS): Promise<AddonPackage> {
  const files = new Map<string, Uint8Array>();
  let total = 0;
  for (const path of await listFiles(dir)) {
    if (files.size >= limits.maxFiles) throw tooManyFiles(limits.maxFiles);
    const data = await readFile(join(dir, path));
    total += data.length;
    if (total > limits.maxBytes) throw tooLarge(limits.maxBytes);
    files.set(path, data);
  }
  return toPackage(files);
}

/** Dateien relativ zu `dir`; symbolische Links sind nicht erlaubt */
async function listFiles(dir: string): Promise<string[]> {
  let entries;
  try {
    entries = await readdir(dir, { recursive: true, withFileTypes: true });
  } catch (err) {
    throw new AddonError("zip-invalid", `Folder ${dir} not readable: ${errorMessage(err)}`);
  }
  const link = entries.find((entry) => entry.isSymbolicLink());
  if (link) throw new AddonError("zip-slip", `Symbolic link not allowed: ${link.name}`);
  return entries
    .filter((entry) => entry.isFile())
    .map((entry) => relative(dir, join(entry.parentPath, entry.name)).split("\\").join("/"))
    .sort();
}

function toPackage(files: Map<string, Uint8Array>): AddonPackage {
  const manifestBytes = files.get(MANIFEST_FILE);
  if (!manifestBytes) throw new AddonError("manifest-missing", `${MANIFEST_FILE} is missing`);
  const manifest = parseManifest(parseJson(manifestBytes));
  assertPackageFiles(manifest, files.keys());
  return { manifest, files };
}

function unzip(buffer: Uint8Array, limits: PackageLimits): Map<string, Uint8Array> {
  let raw: Record<string, Uint8Array>;
  try {
    raw = unzipSync(buffer, { filter: createEntryFilter(limits) });
  } catch (err) {
    if (err instanceof HttpError) throw err;
    throw new AddonError("zip-invalid", `ZIP file is damaged: ${errorMessage(err)}`);
  }
  const files = new Map(Object.entries(raw));
  // Nach dem Entpacken die tatsächliche Größe erneut prüfen
  let total = 0;
  for (const data of files.values()) total += data.length;
  if (total > limits.maxBytes) throw tooLarge(limits.maxBytes);
  return files;
}

/**
 * Der Filter läuft vor der Allokation jedes Eintrags. Er wirft, statt nur `false` zu liefern,
 * damit ein manipuliertes `originalSize` nie zu einer großen Allokation führt.
 */
function createEntryFilter(limits: PackageLimits): (file: UnzipFileInfo) => boolean {
  const seen = new Set<string>();
  let totalBytes = 0;
  return (file) => {
    checkEntryName(file.name, seen);
    if (file.name.endsWith("/")) return false;
    totalBytes += Math.max(file.originalSize, file.size);
    if (seen.size > limits.maxFiles) throw tooManyFiles(limits.maxFiles);
    if (totalBytes > limits.maxBytes) throw tooLarge(limits.maxBytes);
    return true;
  };
}

function checkEntryName(name: string, seen: Set<string>): void {
  const path = name.endsWith("/") ? name.slice(0, -1) : name;
  if (!isSafeRelativePath(path)) {
    throw new AddonError("zip-slip", `Path not allowed in package: ${name}`, { entry: name });
  }
  if (name.endsWith("/")) return;
  if (seen.has(name)) {
    throw new AddonError("zip-invalid", `Duplicate entry in package: ${name}`, { entry: name });
  }
  seen.add(name);
}

function tooLarge(maxBytes: number): AddonError {
  const mb = (maxBytes / 1024 / 1024).toFixed(0);
  return new AddonError("too-large", `Package is larger than ${mb} MB unpacked`, {
    maxMb: Number(mb),
  });
}

function tooManyFiles(maxFiles: number): AddonError {
  return new AddonError("too-many-files", `Package has more than ${maxFiles} files`, { maxFiles });
}

/** Entfernt einen gemeinsamen Wurzelordner, falls alle Dateien darin liegen */
function stripCommonRoot(files: Map<string, Uint8Array>): Map<string, Uint8Array> {
  const names = [...files.keys()];
  const first = names[0]?.split("/")[0];
  if (!first || names.some((name) => !name.startsWith(first + "/"))) return files;
  const prefix = first.length + 1;
  return new Map(names.map((name) => [name.slice(prefix), files.get(name) as Uint8Array]));
}

function parseJson(bytes: Uint8Array): unknown {
  try {
    return JSON.parse(strFromU8(bytes));
  } catch (err) {
    throw new AddonError(
      "manifest-invalid",
      `${MANIFEST_FILE} is not valid JSON: ${errorMessage(err)}`,
    );
  }
}
