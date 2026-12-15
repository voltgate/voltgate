// Backup der Konfiguration: Anlage, Geräte, Addons (Liste und Settings), Ziele der Strategien und
// Einstellungen (Regelung, Verbraucher, Dashboard, System, Sicherheit) als versioniertes JSON. Secrets bleiben
// mit `secret.key` verschlüsselt. Der Import ersetzt alles in einer Transaktion; die Dienste
// übernehmen die neue Konfiguration nach einem Neustart.
import { HttpError } from "@voltgate/sdk/internal";
import {
  CONFIG_BACKUP_FORMAT,
  CONFIG_BACKUP_VERSION,
  type BackupAddon,
  type BackupDevice,
  type BackupStrategyTarget,
  type ConfigBackup,
  type ConfigImportResult,
} from "@voltgate/sdk/schema";
import { transaction, type Database } from "../db/database.js";
import { SecretBox } from "../secrets/secret-box.js";

/** Einstellungen im Backup; Benutzer, Sitzungen und Tokens gehören nicht dazu */
export const BACKUP_SETTING_PREFIXES = ["control.", "dashboard.", "system.", "security."];

type Row = Record<string, unknown>;

/** Datenbank (voltgate.db) und Schlüssel dieser Installation */
export interface ImportTarget {
  db: Database;
  box: SecretBox;
}

const isBackupSetting = (key: string) => BACKUP_SETTING_PREFIXES.some((p) => key.startsWith(p));
const parse = (value: unknown) => JSON.parse(String(value)) as Record<string, unknown>;

export function exportConfig(db: Database, created: number, coreVersion: string): ConfigBackup {
  const site = db.prepare("SELECT nodes FROM site WHERE id = 1").get();
  const addons = (db.prepare("SELECT * FROM addons ORDER BY id").all() as Row[]).map((row) => ({
    ...{ id: String(row.id), version: String(row.version), enabled: Number(row.enabled) === 1 },
    settings: parse(row.settings),
  }));
  const devices = (db.prepare("SELECT * FROM devices ORDER BY id").all() as Row[]).map(deviceOf);
  const nodes = site ? (JSON.parse(String(site.nodes)) as ConfigBackup["site"]["nodes"]) : [];
  const head = { format: CONFIG_BACKUP_FORMAT, version: CONFIG_BACKUP_VERSION } as const;
  return {
    ...{ ...head, created, coreVersion, site: { nodes }, addons, devices },
    ...{ strategyTargets: strategyTargetsOf(db), settings: backupSettingsOf(db) },
  };
}

/** Einstellungen mit den Präfixen fürs Backup (Regelung, Verbraucher, System …) */
function backupSettingsOf(db: Database): Record<string, unknown> {
  return Object.fromEntries(
    (db.prepare("SELECT key, value FROM settings ORDER BY key").all() as Row[])
      .filter((row) => isBackupSetting(String(row.key)))
      .map((row) => [String(row.key), JSON.parse(String(row.value)) as unknown]),
  );
}

function strategyTargetsOf(db: Database): BackupStrategyTarget[] {
  const rows = db.prepare("SELECT * FROM strategy_targets ORDER BY addon, strategy, node").all();
  return (rows as Row[]).map((row) => ({
    ...{ addon: String(row.addon), strategy: String(row.strategy), node: String(row.node) },
    ...{ enabled: Number(row.enabled) === 1, config: parse(row.config) },
  }));
}

function deviceOf(row: Row): BackupDevice {
  return {
    ...{ id: String(row.id), addon: String(row.addon), type: String(row.type) },
    ...{ name: String(row.name), config: parse(row.config), enabled: Number(row.enabled) === 1 },
    created: Number(row.created),
  };
}

/** Prüft das Backup gegen diese Installation (ohne etwas zu ändern) */
export function previewImport(target: ImportTarget, backup: ConfigBackup): ConfigImportResult {
  const { db, box } = target;
  checkVersion(backup);
  const installed = installedAddons(db);
  const missing = backup.addons.filter((addon) => !installed.has(addon.id));
  const skipped = backup.devices.filter((device) => !installed.has(device.addon));
  return {
    ...{ applied: false, restartRequired: false, nodes: backup.site.nodes.length },
    devices: backup.devices.length - skipped.length,
    skippedDevices: skipped.map((d) => d.id),
    addons: backup.addons.filter((addon) => installed.has(addon.id)).map((a) => a.id),
    missingAddons: missing.map(({ id, version }) => ({ id, version })),
    settings: Object.keys(backup.settings).filter(isBackupSetting),
    secretsReadable: secretsReadable(backup, box),
  };
}

function checkVersion(backup: ConfigBackup): void {
  if (backup.version <= CONFIG_BACKUP_VERSION) return;
  throw new HttpError(400, "backup-version", `Backup version ${backup.version} not supported`, {
    supported: CONFIG_BACKUP_VERSION,
  });
}

function installedAddons(db: Database): Set<string> {
  const rows = db.prepare("SELECT id FROM addons").all() as Row[];
  return new Set(rows.map((row) => String(row.id)));
}

/** Alle verschlüsselten Werte lassen sich mit diesem Schlüssel öffnen */
function secretsReadable(backup: ConfigBackup, box: SecretBox): boolean {
  const values = [...backup.addons.map((a) => a.settings), ...backup.devices.map((d) => d.config)]
    .flatMap((record) => Object.values(record))
    .filter((value) => SecretBox.isSealed(value));
  try {
    for (const value of values) box.open(value);
    return true;
  } catch {
    // Anderer Schlüssel oder manipulierte Daten: genau das meldet die Vorschau
    return false;
  }
}

/** Ersetzt Anlage, Geräte (nur installierter Addons), Addon-Settings und Einstellungen */
export function importConfig(
  target: ImportTarget,
  backup: ConfigBackup,
  now: number,
): ConfigImportResult {
  const { db } = target;
  const preview = previewImport(target, backup);
  const installed = new Set(preview.addons);
  transaction(db, () => {
    replaceSite(db, backup, now);
    writeAddons(db, backup.addons, installed);
    db.prepare("DELETE FROM devices").run();
    writeDevices(db, backup.devices, installed);
    writeStrategyTargets(db, backup.strategyTargets ?? [], installed);
    replaceSettings(db, backup.settings);
  });
  return { ...preview, applied: true, restartRequired: true };
}

function replaceSite(db: Database, backup: ConfigBackup, now: number): void {
  db.prepare(
    `INSERT INTO site (id, version, nodes, updated) VALUES (1, 1, ?, ?)
     ON CONFLICT (id) DO UPDATE SET version = site.version + 1, nodes = excluded.nodes,
     updated = excluded.updated`,
  ).run(JSON.stringify(backup.site.nodes), now);
}

/** Nur installierte Addons */
function writeAddons(db: Database, addons: readonly BackupAddon[], installed: Set<string>): void {
  const statement = db.prepare("UPDATE addons SET enabled = ?, settings = ? WHERE id = ?");
  for (const addon of addons.filter((each) => installed.has(each.id))) {
    statement.run(addon.enabled ? 1 : 0, JSON.stringify(addon.settings), addon.id);
  }
}

/** Nur Geräte installierter Addons */
function writeDevices(
  db: Database,
  devices: readonly BackupDevice[],
  installed: Set<string>,
): void {
  const statement = db.prepare(
    "INSERT INTO devices (id, addon, type, name, config, enabled, created) VALUES (?, ?, ?, ?, ?, ?, ?)",
  );
  for (const d of devices.filter((device) => installed.has(device.addon))) {
    statement.run(
      d.id,
      d.addon,
      d.type,
      d.name,
      JSON.stringify(d.config),
      d.enabled ? 1 : 0,
      d.created,
    );
  }
}

/** Ersetzt die Ziele der Strategien; nur die installierter Addons */
function writeStrategyTargets(
  db: Database,
  targets: readonly BackupStrategyTarget[],
  installed: Set<string>,
): void {
  db.prepare("DELETE FROM strategy_targets").run();
  const statement = db.prepare(
    "INSERT INTO strategy_targets (addon, strategy, node, enabled, config) VALUES (?, ?, ?, ?, ?)",
  );
  for (const t of targets.filter((target) => installed.has(target.addon))) {
    statement.run(t.addon, t.strategy, t.node, t.enabled ? 1 : 0, JSON.stringify(t.config));
  }
}

function replaceSettings(db: Database, settings: Record<string, unknown>): void {
  const keys = (db.prepare("SELECT key FROM settings").all() as Row[]).map((r) => String(r.key));
  const remove = db.prepare("DELETE FROM settings WHERE key = ?");
  for (const key of keys.filter(isBackupSetting)) remove.run(key);
  const insert = db.prepare("INSERT INTO settings (key, value) VALUES (?, ?)");
  for (const [key, value] of Object.entries(settings)) {
    if (isBackupSetting(key)) insert.run(key, JSON.stringify(value));
  }
}
