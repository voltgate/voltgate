// Mitgelieferte Addons aus <appDir>/addons/: installieren, wenn sie fehlen oder älter sind (kein Downgrade)
import { compareVersions, errorMessage, isRecord, isValidAddonId } from "@voltgate/sdk/internal";
import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import type { CoreLogger } from "../logger.js";
import type { AddonManager } from "./manager.js";
import { readAddonDir } from "./package.js";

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
  const installed = manager.store.find(id)?.manifest.version;
  // Gleiche oder ältere Version: nichts tun (Downgrade-Sperre)
  if (installed && compareVersions(version, installed) <= 0) {
    logger.debug("bundled addon not newer", { addon: id, bundled: version, installed });
    return;
  }
  await manager.install(pkg, { source: "bundled", tier: "official", enabled: enabled.has(id) });
}

/** `{"enabled": ["view-overview", …]}`; fehlt die Datei, ist nichts aktiv */
async function readEnabledList(dir: string): Promise<Set<string>> {
  const path = join(dir, BUNDLED_STATE_FILE);
  if (!existsSync(path)) return new Set();
  const parsed: unknown = JSON.parse(await readFile(path, "utf8"));
  const list = isRecord(parsed) && Array.isArray(parsed.enabled) ? parsed.enabled : [];
  return new Set(list.filter((id): id is string => typeof id === "string"));
}
