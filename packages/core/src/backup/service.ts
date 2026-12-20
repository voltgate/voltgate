// Backup: Konfiguration exportieren und importieren (mit Vorschau), Snapshot der Historie. Der Import
// ersetzt die Konfiguration; die Dienste übernehmen sie erst nach einem Neustart.
import type { ConfigBackup, ConfigImportResult } from "@voltgate/sdk/schema";
import { join } from "node:path";
import type { SessionStore } from "../auth/sessions.js";
import type { Database } from "../db/database.js";
import type { HistoryService } from "../history/service.js";
import type { CoreLogger } from "../logger.js";
import { SecretBox } from "../secrets/secret-box.js";
import { VERSION } from "../version.js";
import { exportConfig, importConfig, previewImport, type ImportTarget } from "./config-export.js";
import { historySnapshot, type Snapshot } from "./snapshot.js";

export interface BackupServiceDeps {
  db: Database;
  historyDb: Database;
  dataDir: string;
  sessions: SessionStore;
  history: Pick<HistoryService, "flush">;
  clock: { now(): number };
  logger: CoreLogger;
}

export class BackupService {
  private readonly target: ImportTarget;

  constructor(private readonly deps: BackupServiceDeps) {
    const box = new SecretBox(join(deps.dataDir, "secret.key"));
    this.target = { db: deps.db, box, sessions: deps.sessions };
  }

  exportConfig(): ConfigBackup {
    return exportConfig(this.deps.db, this.deps.clock.now(), VERSION);
  }

  /** Mit `preview` nur prüfen und zählen, sonst ersetzen (alle Sitzungen enden, Neustart nötig) */
  importConfig(backup: ConfigBackup, preview: boolean): ConfigImportResult {
    if (preview) return previewImport(this.target, backup);
    const result = importConfig(this.target, backup);
    const { assets, circuits, devices, missingAddons, users, tokens } = result;
    this.deps.logger.warn("config imported, restart required", {
      ...{ assets, circuits, devices, missingAddons: missingAddons.length, users, tokens },
      dropped: result.dropped.length,
    });
    return result;
  }

  /** Schreibt offene Messwerte und kopiert history.db in eine temporäre Datei */
  async historySnapshot(): Promise<Snapshot> {
    this.deps.history.flush();
    return historySnapshot(this.deps.historyDb);
  }
}
