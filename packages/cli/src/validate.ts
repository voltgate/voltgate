// `voltgate-addon validate`: Manifest und Dateien eines gebauten Addons prüfen wie der Core, dazu
// `engines.voltgate` gegen die Plattform-API des installierten SDK
import {
  assertPackageFiles,
  HttpError,
  PLATFORM_API_VERSION,
  satisfies,
} from "@voltgate/sdk/internal";
import type { AddonManifest } from "@voltgate/sdk/schema";
import { listFiles, readManifest } from "./build.js";

/** Prüft den Ordner eines gebauten Addons (z. B. `dist/`); wirft beim ersten Problem */
export async function validateAddon(dir: string): Promise<AddonManifest> {
  const manifest = await readManifest(dir);
  assertPackageFiles(manifest, await listFiles(dir));
  assertEngines(manifest, PLATFORM_API_VERSION);
  return manifest;
}

/**
 * Das Addon wird gegen `api` gebaut und getestet; liegt diese Version nicht in `engines.voltgate`,
 * verspricht das Manifest eine Kompatibilität, die niemand geprüft hat
 */
export function assertEngines(manifest: AddonManifest, api: string): void {
  const range = manifest.engines.voltgate;
  if (satisfies(api, range)) return;
  const message = `built against ${api}, engines.voltgate allows ${range}`;
  throw new HttpError(422, "engines-mismatch", message, { field: "engines.voltgate", api, range });
}
