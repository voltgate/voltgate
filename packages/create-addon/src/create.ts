// Neues Addon-Projekt aus einer Vorlage: gemeinsame Dateien (_shared) und die der Vorlage, Platzhalter
// in Inhalten und Pfaden ersetzt, package.json aus Basis und Ergänzung der Vorlage
import { existsSync, readFileSync } from "node:fs";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const TEMPLATES = ["device", "strategy", "view", "locale"] as const;

/**
 * Wie `ADDON_ID_PATTERN` in @voltgate/sdk (ein Test prüft die Gleichheit); hier ohne das SDK, damit der
 * Generator klein und ohne Abhängigkeiten bleibt
 */
export const ADDON_ID = /^[a-z][a-z0-9-]{1,39}$/;
export type Template = (typeof TEMPLATES)[number];

export interface CreateOptions {
  /** Addon-id, zugleich Ordnername (Standard) */
  name: string;
  template: Template;
  /** Zielordner, Standard `./<name>` */
  dir?: string;
  /** Sprache des Sprachpakets (Vorlage `locale`), Standard `fr` */
  lang?: string;
  /** Versionsangaben für @voltgate/sdk und @voltgate/cli, z. B. `file:…/voltgate-sdk-0.1.0.tgz` */
  sdkSpec?: string;
  cliSpec?: string;
}

/** Ergänzung von package.json je Vorlage (`package.extra.json`) */
interface PackageExtra {
  [field: string]: unknown;
  description?: string;
  scripts?: Record<string, string>;
  devDependencies?: Record<string, string>;
}

const PACKAGE_EXTRA = "package.extra.json";
const PACKAGE_BASE = "package.base.json";
/** Bausteine von package.json, keine Dateien des Projekts */
const NOT_COPIED = new Set([PACKAGE_BASE, PACKAGE_EXTRA]);

/** Legt das Projekt an und liefert den Zielordner */
export async function createAddon(options: CreateOptions): Promise<string> {
  assertOptions(options);
  const target = resolve(options.dir ?? options.name);
  if (existsSync(target) && (await readdir(target)).length > 0) {
    throw new Error(`${target} exists and is not empty`);
  }
  const values = placeholders(options);
  for (const source of ["_shared", options.template]) {
    await copyTemplate(join(templatesDir(), source), target, values);
  }
  await writePackageJson(target, options.template, values);
  return target;
}

function assertOptions({ name, template, lang = "fr" }: CreateOptions): void {
  if (!ADDON_ID.test(name)) {
    throw new Error(`"${name}" is not a valid addon id (lowercase letters, digits, dashes)`);
  }
  if (!TEMPLATES.includes(template)) {
    throw new Error(`Unknown template "${template}" (${TEMPLATES.join(", ")})`);
  }
  if (!/^[a-z]{2,3}(-[A-Z]{2})?$/.test(lang)) throw new Error(`Invalid language code "${lang}"`);
}

/** `templates/` neben dist/ bzw. src/ */
export function templatesDir(): string {
  return resolve(dirname(fileURLToPath(import.meta.url)), "../templates");
}

function placeholders(options: CreateOptions): Record<string, string> {
  const words = options.name.split("-");
  const title = words.map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join(" ");
  return {
    __ID__: options.name,
    __TITLE__: title,
    __CLASS__: title.replaceAll(" ", ""),
    __LANG__: options.lang ?? "fr",
    __SDK_SPEC__: options.sdkSpec ?? `^${packageVersion()}`,
    __CLI_SPEC__: options.cliSpec ?? `^${packageVersion()}`,
  };
}

/** Version dieses Pakets; @voltgate/sdk und @voltgate/cli erscheinen mit derselben Version */
export function packageVersion(): string {
  const path = resolve(templatesDir(), "../package.json");
  return (JSON.parse(readFileSync(path, "utf8")) as { version: string }).version;
}

function replaceAll(text: string, values: Record<string, string>): string {
  return Object.entries(values).reduce((out, [key, value]) => out.replaceAll(key, value), text);
}

/**
 * Kopiert alle Dateien; ein führendes `_` wird zu `.` (npm lässt `.gitignore` sonst nicht ins Paket)
 */
async function copyTemplate(source: string, target: string, values: Record<string, string>) {
  const entries = await readdir(source, { recursive: true, withFileTypes: true });
  for (const entry of entries.filter((e) => e.isFile() && !NOT_COPIED.has(e.name))) {
    const from = join(entry.parentPath, entry.name);
    const path = relative(source, from).split(/[\\/]/).map(dotName).join("/");
    const to = join(target, replaceAll(path, values));
    await mkdir(dirname(to), { recursive: true });
    await writeFile(to, replaceAll(await readFile(from, "utf8"), values));
  }
}

/** `_gitignore` → `.gitignore`; Platzhalter wie `__LANG__` bleiben */
function dotName(part: string): string {
  return /^_[^_]/.test(part) ? `.${part.slice(1)}` : part;
}

/** package.json aus `_shared/package.base.json` und `<vorlage>/package.extra.json` */
async function writePackageJson(
  target: string,
  template: Template,
  values: Record<string, string>,
) {
  const read = async <T>(path: string): Promise<T> =>
    JSON.parse(replaceAll(await readFile(path, "utf8"), values)) as T;
  const base = await read<PackageExtra>(join(templatesDir(), "_shared", PACKAGE_BASE));
  const extraPath = join(templatesDir(), template, PACKAGE_EXTRA);
  const extra = existsSync(extraPath) ? await read<PackageExtra>(extraPath) : {};
  const pkg = mergePackage(base, extra);
  await writeFile(join(target, "package.json"), `${JSON.stringify(pkg, null, 2)}\n`);
}

function mergePackage(base: PackageExtra, extra: PackageExtra): PackageExtra {
  return {
    ...base,
    description: extra.description ?? base.description,
    scripts: { ...base.scripts, ...extra.scripts },
    devDependencies: sortKeys({ ...base.devDependencies, ...extra.devDependencies }),
  };
}

function sortKeys(record: Record<string, string>): Record<string, string> {
  return Object.fromEntries(Object.entries(record).sort(([a], [b]) => a.localeCompare(b)));
}
