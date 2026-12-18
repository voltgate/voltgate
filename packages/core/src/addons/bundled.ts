// Mitgelieferte Addons aus <appDir>/addons/: installieren, wenn sie fehlen oder eine andere Version des
// Pakets haben; aus anderen Quellen nur durch eine neuere Version ersetzen
import { compareVersions, errorMessage, isRecord, isValidAddonId } from "@voltgate/sdk/internal";
import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import type { CoreLogger } from "../logger.js";
import type { AddonManager } from "./manager.js";
import { readAddonDir } from "./package.js";
import type { AddonSource } from "./store.js";

/** Liste der Addons, die bei der Erstinstallation aktiv sind */
export const BUNDLED_STATE_FILE = "bundled.json";

export async function installBundled(
  manager: AddonManager,
  dir: string,
  logger: CoreLogger,
): Promise<void> {
  if (!existsSync(dir)) return;
  const enabled = await readEnabledList(dir);
  const entries = await readdir(dir, { withFileTypes: true });
  for (const entry of entries.filter((e) => e.isDirectory() && isValidAddonId(e.name))) {
    try {
      await installOne(manager, join(dir, entry.name), enabled, logger);
    } catch (err) {
      logger.warn("bundled addon not installed", { addon: entry.name, error: errorMessage(err) });
    }
  }
}

async function installOne(
  manager: AddonManager,
  dir: string,
  enabled: Set<string>,
  logger: CoreLogger,
) {
  const pkg = await readAddonDir(dir);
  const { id, version } = pkg.manifest;
  const installed = manager.store.find(id);
  if (installed && !replaces(version, installed.manifest.version, installed.source)) {
    const current = installed.manifest.version;
    logger.debug("bundled addon kept", { addon: id, bundled: version, installed: current });
    return;
  }
  await manager.install(pkg, { source: "bundled", tier: "official", enabled: enabled.has(id) });
}

/**
 * Mitgelieferte Addons tragen die Version des Cores (build.mjs): Eine Installation aus dem Paket
 * (Quelle `bundled`) folgt ihr bei jeder abweichenden Version, auch zurück. Aus Katalog, Upload oder
 * Ordner installierte Addons ersetzt nur eine neuere Version (Downgrade-Sperre).
 */
export function replaces(bundled: string, installed: string, source: AddonSource): boolean {
  if (source === "bundled") return bundled !== installed;
  return compareVersions(bundled, installed) > 0;
}

/** `{"enabled": ["view-overview", …]}`; fehlt die Datei, ist nichts aktiv */
async function readEnabledList(dir: string): Promise<Set<string>> {
  const path = join(dir, BUNDLED_STATE_FILE);
  if (!existsSync(path)) return new Set();
  const parsed: unknown = JSON.parse(await readFile(path, "utf8"));
  const list = isRecord(parsed) && Array.isArray(parsed.enabled) ? parsed.enabled : [];
  return new Set(list.filter((id): id is string => typeof id === "string"));
}
