// ZIP eines gebauten Addons: feste Zeitstempel, sortierte Pfade (gleiche Quellen → gleiche Prüfsumme)
import { zipSync, type Zippable } from "fflate";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { listFiles } from "./build.js";

const ZIP_MTIME = new Date("2026-01-01T00:00:00Z");

export async function zipDir(dir: string): Promise<Uint8Array> {
  const files: Zippable = {};
  for (const path of (await listFiles(dir)).sort()) {
    files[path] = [await readFile(join(dir, path)), { mtime: ZIP_MTIME }];
  }
  return zipSync(files, { level: 9 });
}
