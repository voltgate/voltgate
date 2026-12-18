// `voltgate-addon release`: alle Addons eines Ordners, deren Version noch nicht im Katalog steht, packen
// und ihren Eintrag `addons/<id>.yaml` im Katalog-Repo schreiben bzw. ergänzen (Vorabversionen im Kanal
// `beta`, sonst `stable`). Ein neuer Eintrag bekommt `added` (Datum des Release, sonst heute); ein
// vorhandenes `added` bleibt. Hochladen der ZIPs als Release-Assets `<id>-v<version>` und der Commit im
// Katalog-Repo bleiben beim Aufrufer.
import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { parse, stringify } from "yaml";
import { readManifest } from "./build.js";
import { packAddon, type CatalogEntry, type CatalogRelease } from "./pack.js";

export interface ReleaseOptions {
  /** Ordner mit einem Unterordner je Addon (z. B. `addons/`) */
  addonsDir: string;
  /** Katalog-Repo mit dem Ordner `addons/` */
  catalog: string;
  /** Ziel der ZIPs */
  out: string;
  /** Basis der Download-URLs: `<baseUrl>/<id>-v<version>/<id>-<version>.zip` */
  baseUrl: string;
  /** `homepage` neuer Einträge; `{id}` wird ersetzt */
  homepage: string;
  /** Lizenztext für alle ZIPs, Standard `<addon>/LICENSE` */
  license?: string;
  /** Stufe neuer Einträge, Standard `community` */
  tier?: CatalogEntry["tier"];
  /** Nur diese Addon-Ordner */
  only?: string[];
  /** Diese Addon-Ordner nie (z. B. Testfixtures) */
  exclude?: string[];
}

export interface ReleaseResult {
  id: string;
  version: string;
  channel: "stable" | "beta";
  /** ZIP, falls gebaut; fehlt, wenn die Version schon im Katalog stand */
  zip?: string;
  /** Tag des Releases, unter dem die ZIP hochgeladen wird */
  tag: string;
  /** Hinweise beim Packen, z. B. fehlender Abschnitt in RELEASES.md */
  warnings: string[];
}

export async function releaseAddons(options: ReleaseOptions): Promise<ReleaseResult[]> {
  const entries = join(options.catalog, "addons");
  if (!existsSync(entries)) throw new Error(`${entries} missing (catalog repository?)`);
  await mkdir(options.out, { recursive: true });
  const results: ReleaseResult[] = [];
  for (const dir of await addonDirs(options)) results.push(await releaseOne(dir, options));
  return results;
}

/** Unterordner mit voltgate-addon.json, gefiltert über `only` und `exclude`, sortiert */
async function addonDirs(options: ReleaseOptions): Promise<string[]> {
  const root = resolve(options.addonsDir);
  const dirs = await readdir(root, { withFileTypes: true });
  const unknown = (options.only ?? []).filter((name) => !dirs.some((d) => d.name === name));
  if (unknown.length > 0) throw new Error(`Unknown addons: ${unknown.join(", ")}`);
  return dirs
    .filter((d) => d.isDirectory() && existsSync(join(root, d.name, "voltgate-addon.json")))
    .map((d) => d.name)
    .filter((name) => !options.exclude?.includes(name))
    .filter((name) => !options.only || options.only.includes(name))
    .sort()
    .map((name) => join(root, name));
}

async function releaseOne(dir: string, options: ReleaseOptions): Promise<ReleaseResult> {
  const { id, version, license } = await readManifest(dir);
  const channel = version.includes("-") ? "beta" : "stable";
  const tag = `${id}-v${version}`;
  const file = join(options.catalog, "addons", `${id}.yaml`);
  const entry = await existingEntry(file);
  if (entry?.channels[channel]?.version === version) {
    return { id, version, channel, tag, warnings: [] };
  }
  const base = entry ?? newEntry(id, options);
  const packed = await packAddon({
    ...{ dir, out: options.out, homepage: base.homepage },
    url: `${options.baseUrl}/${tag}/${id}-${version}.zip`,
    ...(options.license && { license: options.license }),
  });
  const release = packed.entry.channels[channel];
  await writeFile(file, stringify(updatedEntry(base, entry === null, license, channel, release)));
  return { id, version, channel, tag, zip: packed.zip, warnings: packed.warnings };
}

/** Neuer Kanal im Eintrag; `added` nur bei einem neuen Eintrag, ein vorhandenes bleibt */
function updatedEntry(
  base: CatalogEntry,
  isNew: boolean,
  license: string,
  channel: "stable" | "beta",
  release: CatalogRelease | undefined,
) {
  const added = base.added ?? (isNew ? (release?.published ?? today()) : undefined);
  const { channels: previous, ...rest } = base;
  const channels = { ...previous, [channel]: release };
  return { ...rest, license, ...(added && { added }), channels };
}

/** Heutiges Datum (`YYYY-MM-DD`, UTC) für `added` ohne Datum in RELEASES.md */
function today(): string {
  return new Date().toISOString().slice(0, 10);
}

async function existingEntry(file: string): Promise<CatalogEntry | null> {
  if (!existsSync(file)) return null;
  const entry = parse(await readFile(file, "utf8")) as CatalogEntry;
  return { ...entry, channels: entry.channels ?? {} };
}

function newEntry(id: string, options: ReleaseOptions): CatalogEntry {
  const homepage = options.homepage.replaceAll("{id}", id);
  return { id, tier: options.tier ?? "community", homepage, license: "", channels: {} };
}

/** Zeilen für die Konsole: gebaute Addons mit dem Befehl zum Hochladen, unveränderte mit `=` */
export function describeReleases(results: ReleaseResult[], catalog: string): string {
  const lines = results.flatMap((r) => [
    r.zip
      ? `+ ${r.id} ${r.version} (${r.channel}): gh release create ${r.tag} ${r.zip} --latest=false`
      : `= ${r.id} ${r.version} (${r.channel})`,
    ...r.warnings.map((warning) => `  warning: ${warning}`),
  ]);
  const built = results.some((r) => r.zip);
  if (built) lines.push("", `Then check ${catalog}/addons (npm run check) and commit.`);
  return lines.join("\n");
}
