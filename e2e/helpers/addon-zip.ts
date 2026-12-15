// Packt einen gebauten Addon-Ordner (z. B. addons/hello-worker/dist) als ZIP für den Upload
import { zipSync } from "fflate";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";

const ROOT = resolve(import.meta.dirname, "../..");

export function addonZip(addon: string): { name: string; mimeType: string; buffer: Buffer } {
  const dir = join(ROOT, "addons", addon, "dist");
  const files: Record<string, Uint8Array> = {};
  for (const entry of readdirSync(dir, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const path = join(entry.parentPath, entry.name);
    files[relative(dir, path)] = readFileSync(path);
  }
  return { name: `${addon}.zip`, mimeType: "application/zip", buffer: Buffer.from(zipSync(files)) };
}
