// `voltgate-addon pack`: prüfen, bauen, ZIP mit LICENSE und THIRD_PARTY_NOTICES.md, sha256 und Katalog-Eintrag
// (`<out>/<id>.yaml`, zum Einreichen als `addons/<id>.yaml` im Katalog-Repo)
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { stringify } from "yaml";
import { buildAddon } from "./build.js";
import { validateAddon } from "./validate.js";
import { zipDir } from "./zip.js";

export interface PackOptions {
  dir: string;
  /** Zielordner von ZIP und YAML, Standard `<dir>/release` */
  out?: string;
  /** Download-URL der ZIP für den Katalog-Eintrag */
  url?: string;
  /** Lizenztext, Standard `<dir>/LICENSE` */
  license?: string;
  /** `homepage` im Eintrag, Standard aus package.json (`homepage` bzw. `repository`) */
  homepage?: string;
}

export interface CatalogRelease {
  version: string;
  url: string;
  sha256: string;
}

/** Eintrag `addons/<id>.yaml` im Katalog-Repo */
export interface CatalogEntry {
  id: string;
  tier: "official" | "community";
  homepage: string;
  license: string;
  channels: { stable?: CatalogRelease; beta?: CatalogRelease };
}

export interface PackResult {
  zip: string;
  sha256: string;
  entry: CatalogEntry;
  /** Eintrag als YAML (zum Einreichen im Katalog-Repo) */
  yaml: string;
  /** Datei mit dem YAML-Eintrag */
  entryFile: string;
}

export async function packAddon(options: PackOptions): Promise<PackResult> {
  const dir = resolve(options.dir);
  const license = options.license ?? join(dir, "LICENSE");
  if (!existsSync(license)) throw new Error(`${license} missing: the ZIP needs a license text`);
  const built = await buildAddon({ dir });
  await copyFile(license, join(built, "LICENSE"));
  const manifest = await validateAddon(built);
  const zip = await zipDir(built);
  const out = options.out ?? join(dir, "release");
  const name = `${manifest.id}-${manifest.version}.zip`;
  await mkdir(out, { recursive: true });
  await writeFile(join(out, name), zip);
  const sha256 = createHash("sha256").update(zip).digest("hex");
  const homepage = options.homepage ?? (await homepageOf(dir));
  const url = options.url ?? `${homepage}/releases/download/v${manifest.version}/${name}`;
  const entry = catalogEntry(manifest, homepage, { version: manifest.version, url, sha256 });
  const entryFile = join(out, `${manifest.id}.yaml`);
  await writeFile(entryFile, stringify(entry));
  return { zip: join(out, name), sha256, entry, yaml: stringify(entry), entryFile };
}

function catalogEntry(
  manifest: { id: string; license: string; version: string },
  homepage: string,
  release: CatalogRelease,
): CatalogEntry {
  const channel = manifest.version.includes("-") ? "beta" : "stable";
  const { id, license } = manifest;
  return { id, tier: "community", homepage, license, channels: { [channel]: release } };
}

/** `homepage` bzw. `repository` aus package.json (ohne `git+` und `.git`), sonst ein Platzhalter */
async function homepageOf(dir: string): Promise<string> {
  const path = join(dir, "package.json");
  if (!existsSync(path)) return "https://example.com/your-addon";
  const pkg = JSON.parse(await readFile(path, "utf8")) as {
    homepage?: string;
    repository?: string | { url?: string };
  };
  const repo = typeof pkg.repository === "string" ? pkg.repository : pkg.repository?.url;
  const url = pkg.homepage ?? repo ?? "https://example.com/your-addon";
  return url
    .replace(/^git\+/, "")
    .replace(/\.git$/, "")
    .replace(/#.*$/, "");
}
