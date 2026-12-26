// Konfiguration aus /etc/voltgate/config.json, überschreibbar per CLI-Argument, mit Standardwerten
import { errorMessage, formatIssues, isRecord, schemaIssues } from "@voltgate/sdk/internal";
import { HostName } from "@voltgate/sdk/schema";
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import Type, { type Static } from "typebox";

export const DEFAULT_CONFIG_PATH = "/etc/voltgate/config.json";

const Url = Type.String({ pattern: "^https?://" });
/** Leer schaltet den Dienst ab */
const OptionalUrl = Type.Union([Url, Type.Literal("")]);

/** Adresssuche (Nominatim) über den Core, → ADR-034 */
export const DEFAULT_GEOCODE_URL = "https://nominatim.openstreetmap.org";
/** Kartenkacheln, die der Browser lädt; `{z}`, `{x}` und `{y}` sind Pflicht */
export const DEFAULT_TILE_URL = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
const TILE_PLACEHOLDERS = ["{z}", "{x}", "{y}"];

/** Inhalt der Datei; alle Felder optional */
export const ConfigFile = Type.Object(
  {
    host: Type.Optional(Type.String({ minLength: 1 })),
    port: Type.Optional(Type.Integer({ minimum: 1, maximum: 65535 })),
    dataDir: Type.Optional(Type.String({ minLength: 1 })),
    https: Type.Optional(Type.Object({ cert: Type.String(), key: Type.String() })),
    /** Weitere Namen, unter denen der Core antwortet (Reverse Proxy, eigene Domain; → ADR-020) */
    allowedHosts: Type.Optional(Type.Array(HostName)),
    releaseUrl: Type.Optional(Url),
    /** minisign-Public-Key für Releases statt OFFICIAL_RELEASE_KEY (Test-Releases, eigene Builds) */
    releaseKey: Type.Optional(Type.String({ minLength: 1 })),
    catalogUrl: Type.Optional(Url),
    /** minisign-Public-Key des offiziellen Katalogs statt OFFICIAL_CATALOG_KEY (Tests, lokaler Katalog) */
    catalogKey: Type.Optional(Type.String({ minLength: 1 })),
    /** Basis der Adresssuche (Nominatim-API); leer = keine Suche */
    geocodeUrl: Type.Optional(OptionalUrl),
    /** Vorlage der Kartenkacheln mit `{z}`, `{x}`, `{y}`; leer = keine Karte */
    tileUrl: Type.Optional(OptionalUrl),
    timeScale: Type.Optional(Type.Number({ exclusiveMinimum: 0, maximum: 10_000 })),
    /** Startzeit der Uhr (ISO 8601), nur außerhalb von Produktion; für Simulator und Tests */
    startTime: Type.Optional(Type.String({ format: "date-time" })),
    logLevel: Type.Optional(Type.Union([Type.Literal("info"), Type.Literal("debug")])),
    /** mDNS-Treffer aus einer JSON-Datei statt aus dem Netz, nur außerhalb von Produktion (E2E) */
    mdnsFile: Type.Optional(Type.String({ minLength: 1 })),
    shellDir: Type.Optional(Type.String({ minLength: 1 })),
    bundledAddonsDir: Type.Optional(Type.String({ minLength: 1 })),
    vendorDir: Type.Optional(Type.String({ minLength: 1 })),
  },
  { additionalProperties: false },
);
export type ConfigFile = Static<typeof ConfigFile>;

export interface CoreConfig {
  host: string;
  port: number;
  dataDir: string;
  https?: { cert: string; key: string };
  /** Zusätzlich erlaubte Hostnamen in Kleinbuchstaben */
  allowedHosts: string[];
  releaseUrl?: string;
  releaseKey?: string;
  catalogUrl?: string;
  catalogKey?: string;
  /** Leer = keine Adresssuche */
  geocodeUrl: string;
  /** Leer = keine Karte */
  tileUrl: string;
  timeScale?: number;
  startTime?: string;
  logLevel: "info" | "debug";
  mdnsFile?: string;
  /** Statische Dateien der Shell */
  shellDir: string;
  /** Mitgelieferte Addons (Ordner pro Addon und `bundled.json`) */
  bundledAddonsDir: string;
  /** Geteilte Module der Import Map (`lit`, `@voltgate/ui`, `@voltgate/sdk/view`) */
  vendorDir: string;
}

export interface CliOptions {
  command: "serve" | "reset-password";
  /** `reset-password <anmeldename>`; ohne Angabe gilt der älteste Admin */
  login?: string;
  configPath: string;
  /** `--config` ausdrücklich angegeben: dann muss die Datei existieren */
  explicitConfig: boolean;
  overrides: ConfigFile;
}

export class ConfigError extends Error {
  override name = "ConfigError";
}

/** Ordner neben dem gebauten main.mjs, z. B. `public` (Shell) oder `addons` */
export function appDir(name: string): string {
  return resolve(dirname(fileURLToPath(import.meta.url)), name);
}

/** Liest die Datei (falls vorhanden), legt CLI-Werte darüber und ergänzt Standardwerte */
export async function loadConfig(options: CliOptions): Promise<CoreConfig> {
  const file = await readConfigFile(options.configPath, options.explicitConfig);
  const merged = { ...file, ...options.overrides };
  checkConfig(merged, options.configPath);
  return withDefaults(merged, dirname(resolve(options.configPath)));
}

/** Ergänzt Standardwerte und löst relative Pfade gegen `baseDir` auf (exportiert für Tests) */
export function withDefaults(file: ConfigFile, baseDir: string): CoreConfig {
  return {
    host: file.host ?? "0.0.0.0",
    port: file.port ?? 80,
    dataDir: resolve(baseDir, file.dataDir ?? "/var/lib/voltgate"),
    https: file.https && {
      cert: resolve(baseDir, file.https.cert),
      key: resolve(baseDir, file.https.key),
    },
    allowedHosts: (file.allowedHosts ?? []).map((name) => name.toLowerCase()),
    ...{ releaseUrl: file.releaseUrl, releaseKey: file.releaseKey },
    ...{ catalogUrl: file.catalogUrl, catalogKey: file.catalogKey },
    geocodeUrl: file.geocodeUrl ?? DEFAULT_GEOCODE_URL,
    tileUrl: file.tileUrl ?? DEFAULT_TILE_URL,
    ...{ timeScale: file.timeScale, startTime: file.startTime },
    logLevel: file.logLevel ?? "info",
    ...pathDefaults(file, baseDir),
  };
}

/** Ordner und Dateien: relativ zu `baseDir`, sonst neben main.mjs */
function pathDefaults(file: ConfigFile, baseDir: string) {
  const at = (path: string | undefined, fallback: string) =>
    path ? resolve(baseDir, path) : appDir(fallback);
  return {
    mdnsFile: file.mdnsFile && resolve(baseDir, file.mdnsFile),
    shellDir: at(file.shellDir, "public"),
    bundledAddonsDir: at(file.bundledAddonsDir, "addons"),
    vendorDir: at(file.vendorDir, "vendor"),
  };
}

function checkConfig(value: unknown, path: string): asserts value is ConfigFile {
  const issues = schemaIssues(ConfigFile, value);
  if (issues.length > 0) {
    throw new ConfigError(`Konfiguration ${path} ungültig: ${formatIssues(issues)}`);
  }
  const { tileUrl } = value as ConfigFile;
  if (tileUrl && !TILE_PLACEHOLDERS.every((part) => tileUrl.includes(part))) {
    throw new ConfigError(`Konfiguration ${path} ungültig: tileUrl braucht {z}, {x} und {y}`);
  }
}

async function readConfigFile(path: string, required: boolean): Promise<Record<string, unknown>> {
  let text: string;
  try {
    text = await readFile(path, "utf8");
  } catch (err) {
    if (!required && (err as NodeJS.ErrnoException).code === "ENOENT") return {};
    throw new ConfigError(`Konfiguration ${path} nicht lesbar: ${errorMessage(err)}`, {
      cause: err,
    });
  }
  return parseConfigText(text, path);
}

function parseConfigText(text: string, path: string): Record<string, unknown> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (err) {
    throw new ConfigError(`Konfiguration ${path} ist kein JSON: ${errorMessage(err)}`, {
      cause: err,
    });
  }
  if (!isRecord(parsed)) throw new ConfigError(`Konfiguration ${path} ist kein JSON-Objekt`);
  return parsed;
}
