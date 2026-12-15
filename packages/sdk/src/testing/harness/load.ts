// Manifest und Worker-Modul eines Addon-Ordners für den Harness laden
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { errorMessage } from "../../internal/errors.js";
import { parseManifest } from "../../internal/manifest.js";
import { MANIFEST_FILE, type AddonManifest } from "../../schema/manifest.js";
import type { AddonDefinition } from "../../worker.js";

const SOURCE_EXTENSIONS = [".ts", ".mts", ".js", ".mjs"];
let instance = 0;

export async function readAddonManifest(addonDir: string): Promise<AddonManifest> {
  const path = join(addonDir, MANIFEST_FILE);
  try {
    return parseManifest(JSON.parse(await readFile(path, "utf8")));
  } catch (err) {
    throw new Error(`${path}: ${errorMessage(err)}`, { cause: err });
  }
}

/**
 * Quelle des Workers (`worker.mjs` → `src/worker.ts`), sonst die gebaute Datei. Jeder Harness lädt
 * das Modul neu (Zustand auf Modulebene von `src/worker.ts` wird nicht geteilt).
 */
export async function loadDefinition(
  addonDir: string,
  manifest: AddonManifest,
  module?: string,
): Promise<AddonDefinition> {
  if (!manifest.worker) throw new Error(`${manifest.id} has no worker`);
  const path = module ?? workerSource(addonDir, manifest.worker);
  const loaded = (await import(`${pathToFileURL(path).href}?harness=${++instance}`)) as {
    default?: AddonDefinition;
  };
  if (!loaded.default) throw new Error(`${path} must export default defineAddon({...})`);
  return loaded.default;
}

function workerSource(addonDir: string, worker: string): string {
  const base = worker.replace(/\.m?js$/, "");
  const candidates = SOURCE_EXTENSIONS.map((ext) => join(addonDir, "src", base + ext));
  return candidates.find((path) => existsSync(path)) ?? join(addonDir, worker);
}
