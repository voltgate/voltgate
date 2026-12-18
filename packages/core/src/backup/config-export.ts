// Backup der Konfiguration: Haus, Geräte, Verbindungen, Addons (Liste und Settings), Ziele der
// Strategien, Einstellungen (Regelung, Verbraucher, Dashboard, System, Sicherheit) und ab Version 3
// Benutzer, Freigaben, Favoriten und Tokens (`users-export.ts`) als versioniertes JSON. Secrets
// bleiben mit `secret.key` verschlüsselt. Der Import ersetzt alles in einer Transaktion; die Dienste
// übernehmen die neue Konfiguration nach einem Neustart. Version 1 (Anlagenbaum) wird über
// `convertSite` umgewandelt wie bei der Migration 007.
import { convertSite, HttpError, storedSwitchable } from "@voltgate/sdk/internal";
import {
  CONFIG_BACKUP_FORMAT,
  CONFIG_BACKUP_VERSION,
  type BackupAddon,
  type BackupDevice,
  type BackupStrategyTarget,
  type ConfigBackup,
  type ConfigImportResult,
} from "@voltgate/sdk/schema";
import { AssetRepo } from "../assets/asset-repo.js";
import type { SessionStore } from "../auth/sessions.js";
import { transaction, type Database } from "../db/database.js";
import { parseProvides, providesText } from "../devices/device-store.js";
import { HouseRepo } from "../house/house-repo.js";
import { writeConvertedSite } from "../house/migrate-site.js";
import { SecretBox } from "../secrets/secret-box.js";
import {
  exportUsers,
  importUsers,
  keepUserAssets,
  restoreUserAssets,
  USERS_BACKUP_VERSION,
  usersCounts,
} from "./users-export.js";

/** Einstellungen im Backup; Benutzer und Tokens stehen in eigenen Feldern, Sitzungen nie */
export const BACKUP_SETTING_PREFIXES = ["control.", "dashboard.", "system.", "security."];

type Row = Record<string, unknown>;

/** Datenbank (voltgate.db), Schlüssel und Sitzungen dieser Installation */
export interface ImportTarget {
  db: Database;
  box: SecretBox;
  sessions: SessionStore;
}

const isBackupSetting = (key: string) => BACKUP_SETTING_PREFIXES.some((p) => key.startsWith(p));
const parse = (value: unknown) => JSON.parse(String(value)) as Record<string, unknown>;

export function exportConfig(db: Database, created: number, coreVersion: string): ConfigBackup {
  const addons = (db.prepare("SELECT * FROM addons ORDER BY id").all() as Row[]).map((row) => ({
    ...{ id: String(row.id), version: String(row.version), enabled: Number(row.enabled) === 1 },
    settings: parse(row.settings),
  }));
  const devices = (db.prepare("SELECT * FROM devices ORDER BY id").all() as Row[]).map(deviceOf);
  const head = { format: CONFIG_BACKUP_FORMAT, version: CONFIG_BACKUP_VERSION } as const;
  return {
    ...{ ...head, created, coreVersion, house: houseOf(db), assets: new AssetRepo(db).list() },
    ...{ addons, devices },
    ...{ strategyTargets: strategyTargetsOf(db), settings: backupSettingsOf(db) },
    ...exportUsers(db),
  };
}

function houseOf(db: Database): NonNullable<ConfigBackup["house"]> {
  const repo = new HouseRepo(db);
  return {
    floors: repo.floors(),
    rooms: repo.rooms(),
    circuits: repo.circuits(),
    grid: repo.grid(),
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
  const provides = parseProvides(typeof row.provides === "string" ? row.provides : null);
  return {
    ...{ id: String(row.id), addon: String(row.addon), type: String(row.type) },
    ...{ name: String(row.name), config: parse(row.config), enabled: Number(row.enabled) === 1 },
    created: Number(row.created),
    ...(provides ? { provides } : {}),
    ...(typeof row.model === "string" ? { model: row.model } : {}),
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
    ...{ applied: false, restartRequired: false, ...houseCounts(backup, installed) },
    devices: backup.devices.length - skipped.length,
    skippedDevices: skipped.map((d) => d.id),
    addons: backup.addons.filter((addon) => installed.has(addon.id)).map((a) => a.id),
    missingAddons: missing.map(({ id, version }) => ({ id, version })),
    settings: Object.keys(backup.settings).filter(isBackupSetting),
    ...usersCounts(backup),
    secretsReadable: secretsReadable(backup, box),
  };
}

/** Geräte, Kreise und verworfene Einträge (Geräte bzw. Knoten ohne übernommene Verbindung) */
function houseCounts(backup: ConfigBackup, installed: Set<string>) {
  const deviceIds = importedDevices(backup, installed);
  if (backup.version === 1) {
    const converted = convertSite(backup.site?.nodes ?? [], deviceIds);
    const dropped = converted.dropped.map((d) => d.node);
    return { assets: converted.assets.length, circuits: converted.circuits.length, dropped };
  }
  const assets = backup.assets ?? [];
  const dropped = assets.filter((a) => !deviceIds.has(a.device)).map((a) => a.id);
  const circuits = backup.house?.circuits.length ?? 0;
  return { assets: assets.length - dropped.length, circuits, dropped };
}

function importedDevices(backup: ConfigBackup, installed: Set<string>): Set<string> {
  return new Set(backup.devices.filter((d) => installed.has(d.addon)).map((d) => d.id));
}

function checkVersion(backup: ConfigBackup): void {
  if (backup.version <= CONFIG_BACKUP_VERSION) return;
  throw new HttpError(422, "backup-version", `Backup version ${backup.version} not supported`, {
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

/** Ersetzt Haus, Geräte und Verbindungen (nur installierter Addons), Addon-Settings und Einstellungen */
export function importConfig(target: ImportTarget, backup: ConfigBackup): ConfigImportResult {
  const { db } = target;
  const preview = previewImport(target, backup);
  // Wie die Vorschau: Addons dieser Installation, nicht nur die im Backup genannten
  const installed = installedAddons(db);
  transaction(db, () => {
    // Version 1 und 2: Freigaben und Favoriten überleben das Löschen der Geräte
    const kept = backup.version < USERS_BACKUP_VERSION ? keepUserAssets(db) : null;
    clearHouse(db);
    writeAddons(db, backup.addons, installed);
    db.prepare("DELETE FROM devices").run();
    writeDevices(db, backup.devices, installed);
    writeStrategyTargets(db, backup.strategyTargets ?? [], installed);
    replaceSettings(db, backup.settings);
    writeHouse(db, backup, installed);
    if (kept) restoreUserAssets(db, kept);
    else importUsers(db, backup, target.sessions);
  });
  return { ...preview, applied: true, restartRequired: true };
}

/** Erst Zähler-Verweise lösen, dann Geräte, Kreise, Räume und Etagen löschen */
function clearHouse(db: Database): void {
  db.prepare("UPDATE circuits SET meter = NULL").run();
  for (const table of ["assets", "circuits", "rooms", "floors"])
    db.prepare(`DELETE FROM ${table}`).run();
  new HouseRepo(db).setGrid({});
}

/** Version 1 über `convertSite` (wie die Migration), Version 2 direkt */
function writeHouse(db: Database, backup: ConfigBackup, installed: Set<string>): void {
  const created = new Map(
    backup.devices.filter((d) => installed.has(d.addon)).map((d) => [d.id, d.created]),
  );
  if (backup.version === 1) {
    const converted = convertSite(backup.site?.nodes ?? [], new Set(created.keys()));
    writeConvertedSite(db, converted, created);
  } else writeHouseV2(db, backup, new Set(created.keys()));
}

function writeHouseV2(db: Database, backup: ConfigBackup, devices: Set<string>): void {
  const house = new HouseRepo(db);
  const repo = new AssetRepo(db);
  const { floors = [], rooms = [], circuits = [], grid = {} } = backup.house ?? {};
  for (const floor of floors) house.insertFloor(floor);
  for (const room of rooms) house.insertRoom(room);
  for (const circuit of circuits) house.insertCircuit({ ...circuit, meter: null });
  const assets = (backup.assets ?? []).filter((asset) => devices.has(asset.device));
  // Speicher immer mit Erlaubnis, sonst nur Verbraucher (wie beim Anlegen)
  for (const asset of assets)
    repo.insert({
      ...asset,
      switchable: storedSwitchable(asset.function, asset.switchable, undefined),
    });
  const imported = new Set(assets.map((asset) => asset.id));
  for (const circuit of circuits.filter((c) => c.meter !== null && imported.has(c.meter)))
    house.updateCircuit(circuit);
  house.setGrid(grid);
}

/** Nur installierte Addons */
function writeAddons(db: Database, addons: readonly BackupAddon[], installed: Set<string>): void {
  const statement = db.prepare("UPDATE addons SET enabled = ?, settings = ? WHERE id = ?");
  for (const addon of addons.filter((each) => installed.has(each.id))) {
    statement.run(addon.enabled ? 1 : 0, JSON.stringify(addon.settings), addon.id);
  }
}

/** Nur Verbindungen installierter Addons */
function writeDevices(
  db: Database,
  devices: readonly BackupDevice[],
  installed: Set<string>,
): void {
  const statement = db.prepare(
    `INSERT INTO devices (id, addon, type, name, config, enabled, created, provides, model)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  for (const d of devices.filter((device) => installed.has(device.addon))) {
    statement.run(
      ...[d.id, d.addon, d.type, d.name, JSON.stringify(d.config), d.enabled ? 1 : 0, d.created],
      ...[providesText(d.provides ?? null), d.model ?? null],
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
