// `voltgate-addon validate`: Manifest und Dateien eines gebauten Addons prüfen wie der Core
import { assertPackageFiles } from "@voltgate/sdk/internal";
import type { AddonManifest } from "@voltgate/sdk/schema";
import { listFiles, readManifest } from "./build.js";

/** Prüft den Ordner eines gebauten Addons (z. B. `dist/`); wirft beim ersten Problem */
export async function validateAddon(dir: string): Promise<AddonManifest> {
  const manifest = await readManifest(dir);
  assertPackageFiles(manifest, await listFiles(dir));
  return manifest;
}
