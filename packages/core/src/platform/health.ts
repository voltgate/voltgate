// health.json für den Root-Updater: Die neue Version gilt erst als gesund, wenn sie diese Datei schreibt
// (nach READY=1). Fehlt sie nach dem Update, rollt der Updater zurück.
import {
  HEALTH_FILE,
  UPDATE_DATA_SUBDIR,
  errorMessage,
  type HealthReport,
} from "@voltgate/sdk/internal";
import { writeAtomic } from "@voltgate/sdk/internal/node";
import { join } from "node:path";

export function healthDir(dataDir: string): string {
  return join(dataDir, UPDATE_DATA_SUBDIR);
}

export async function writeHealth(dataDir: string, report: HealthReport): Promise<void> {
  try {
    await writeAtomic(healthDir(dataDir), HEALTH_FILE, JSON.stringify(report) + "\n", 0o750);
  } catch (err) {
    throw new Error(`health.json nicht geschrieben: ${errorMessage(err)}`, { cause: err });
  }
}
