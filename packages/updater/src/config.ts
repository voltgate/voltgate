// Die Felder von /etc/voltgate/config.json, die der Updater braucht (den Rest prüft der Core)
import { RELEASE_URL, errorMessage, isRecord } from "@voltgate/sdk/internal";
import { readFile } from "node:fs/promises";

export const DEFAULT_CONFIG_PATH = "/etc/voltgate/config.json";
const DEFAULT_DATA_DIR = "/var/lib/voltgate";

export interface UpdaterConfig {
  releaseUrl: string;
  releaseKey?: string;
  dataDir: string;
}

export async function loadUpdaterConfig(path: string): Promise<UpdaterConfig> {
  let raw: unknown;
  try {
    raw = JSON.parse(await readFile(path, "utf8"));
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") raw = {};
    else
      throw new Error(`Konfiguration ${path} nicht lesbar: ${errorMessage(err)}`, { cause: err });
  }
  if (!isRecord(raw)) throw new Error(`Konfiguration ${path} ist kein JSON-Objekt`);
  return {
    releaseUrl: optionalString(raw, "releaseUrl", path) ?? RELEASE_URL,
    releaseKey: optionalString(raw, "releaseKey", path),
    dataDir: optionalString(raw, "dataDir", path) ?? DEFAULT_DATA_DIR,
  };
}

function optionalString(
  raw: Record<string, unknown>,
  key: string,
  path: string,
): string | undefined {
  const value = raw[key];
  if (value === undefined) return undefined;
  if (typeof value !== "string" || value === "") {
    throw new Error(`Konfiguration ${path}: ${key} muss ein Text sein`);
  }
  return value;
}
