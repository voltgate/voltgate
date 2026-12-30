// Backup: Konfiguration exportieren und importieren (mit Vorschau), Snapshot der Historie. Der Import
// ersetzt die Konfiguration; die Dienste übernehmen sie erst nach einem Neustart.
import type { ConfigBackup, ConfigImportResult } from "@voltgate/sdk/schema";
import { join } from "node:path";
import type { AddonStore } from "../addons/store.js";
import { AssetRepo } from "../assets/asset-repo.js";
import type { AuthService } from "../auth/service.js";
import { StrategyRepo } from "../control/strategy-repo.js";
import type { Database } from "../db/database.js";
import { NotificationRuleRepo } from "../notifications/rule-repo.js";
import { SettingsRepo } from "../db/settings-repo.js";
import { DeviceStore } from "../devices/device-store.js";
import { HouseRepo } from "../house/house-repo.js";
import type { HistoryService } from "../history/service.js";
import type { CoreLogger } from "../logger.js";
import { SecretBox } from "../secrets/secret-box.js";
import { VERSION } from "../version.js";
import {
  exportConfig,
  importConfig,
  previewImport,
  type ConfigRepos,
  type ImportTarget,
} from "./config-export.js";
import { historySnapshot, type Snapshot } from "./snapshot.js";

export interface BackupServiceDeps {
  db: Database;
  historyDb: Database;
  dataDir: string;
  addons: AddonStore;
  auth: Pick<
    AuthService,
    "users" | "tokens" | "grants" | "favorites" | "dashboards" | "sessions" | "publicReadChanged"
  >;
  history: Pick<HistoryService, "flush">;
  clock: { now(): number };
  logger: CoreLogger;
}

export class BackupService {
  private readonly target: ImportTarget;

  constructor(private readonly deps: BackupServiceDeps) {
    const box = new SecretBox(join(deps.dataDir, "secret.key"));
    this.target = { db: deps.db, box, repos: reposOf(deps) };
  }

  exportConfig(): ConfigBackup {
    return exportConfig(this.target.repos, this.deps.clock.now(), VERSION);
  }

  /** Mit `preview` nur prüfen und zählen, sonst ersetzen (alle Sitzungen enden, Neustart nötig) */
  importConfig(backup: ConfigBackup, preview: boolean): ConfigImportResult {
    if (preview) return previewImport(this.target, backup);
    const { notes, ...result } = importConfig(this.target, backup);
    // Der Import schreibt `security.publicRead` direkt, nicht über den Setter
    this.deps.auth.publicReadChanged();
    const { assets, circuits, devices, missingAddons, users, tokens } = result;
    // Hinweise der Umwandlungen älterer Backups wie die Migrationen beim Start
    for (const note of notes) this.deps.logger[note.level](note.msg, note.fields);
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

/** Repositories über voltgate.db; Benutzer, Tokens und Sitzungen aus dem `AuthService` */
function reposOf(deps: BackupServiceDeps): ConfigRepos {
  const { db, auth } = deps;
  const settings = new SettingsRepo(db);
  const { users, tokens, grants, favorites, dashboards, sessions } = auth;
  return {
    ...{ addons: deps.addons, devices: new DeviceStore(db), assets: new AssetRepo(db) },
    ...{ house: new HouseRepo(db), strategies: new StrategyRepo(db, settings), settings },
    notifications: new NotificationRuleRepo(db),
    ...{ users, tokens, grants, favorites, dashboards, sessions },
  };
}
