// Packt einen gebauten Addon-Ordner (z. B. addons/hello-worker/dist) als ZIP für den Upload
import { builtAddonZip } from "./fake-catalog.mjs";

export function addonZip(addon: string): { name: string; mimeType: string; buffer: Buffer } {
  const buffer = Buffer.from(builtAddonZip(addon));
  return { name: `${addon}.zip`, mimeType: "application/zip", buffer };
}
