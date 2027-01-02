// Backup der Konfiguration: Haus, Geräte, Verbindungen, Addons (Liste und Settings), Ziele der
// Strategien, Einstellungen (Regelung, Verbraucher, Dashboard, System, Sicherheit) und ab Version 3
// Benutzer, Freigaben, Favoriten und Tokens (`users-export.ts`) sowie die Benachrichtigungen je Gerät
// als versioniertes JSON. Secrets bleiben mit `secret.key` verschlüsselt. Der Import ersetzt alles in
// einer Transaktion; die Dienste übernehmen die neue Konfiguration nach einem Neustart. Version 1
// (Anlagenbaum) wird über `convertSite` umgewandelt wie bei der Migration 007 und in `site-v1.ts`
// geschrieben.
import { convertSite, HttpError, storedSwitchable } from "@voltgate/sdk/internal";
import {
  CONFIG_BACKUP_FORMAT,
  CONFIG_BACKUP_VERSION,
  type BackupAddon,
  type BackupAsset,
  type BackupDevice,
  type BackupStrategyTarget,
  type ConfigBackup,
  type ConfigImportResult,
  type SettingValues,
} from "@voltgate/sdk/schema";
import type { AddonStore } from "../addons/store.js";
import type { AssetRepo } from "../assets/asset-repo.js";
import { removeFromHoldLists } from "../assets/hold-lists.js";
import { moveStorageValues, splitBatteryStrategy } from "../control/storage-migration.js";
import type { MigrationNote } from "../db/migrate.js";
import type { StrategyRepo } from "../control/strategy-repo.js";
import { transaction, type Database } from "../db/database.js";
import type { SettingsRepo } from "../db/settings-repo.js";
import type { DeviceRecord, DeviceStore } from "../devices/device-store.js";
import type { NotificationRuleRepo } from "../notifications/rule-repo.js";
import { checkedFeedIn } from "../house/feed-in.js";
import type { HouseRepo } from "../house/house-repo.js";
import { SecretBox } from "../secrets/secret-box.js";
import { writeSiteV1 } from "./site-v1.js";
import {
  exportUsers,
  importUsers,
  keepUserAssets,
  restoreUserAssets,
  USERS_BACKUP_VERSION,
  usersCounts,
  type UserRepos,
} from "./users-export.js";

/** Einstellungen im Backup; Benutzer und Tokens stehen in eigenen Feldern, Sitzungen nie */
export const BACKUP_SETTING_PREFIXES = ["control.", "dashboard.", "system.", "security."];

/** Repositories der Konfiguration in voltgate.db */
export interface ConfigRepos extends UserRepos {
  addons: Pick<AddonStore, "entries" | "restoreEntry">;
  devices: DeviceStore;
  assets: AssetRepo;
  house: HouseRepo;
  strategies: StrategyRepo;
  settings: SettingsRepo;
  notifications: NotificationRuleRepo;
}

/** Repositories und Schlüssel dieser Installation; `db` für die Transaktion des Imports */
export interface ImportTarget {
  db: Database;
  box: SecretBox;
  repos: ConfigRepos;
}

const isBackupSetting = (key: string) => BACKUP_SETTING_PREFIXES.some((p) => key.startsWith(p));

/** Vergleich wie `ORDER BY` in SQLite (Bytes, nicht Sprache) */
const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

export function exportConfig(
  repos: ConfigRepos,
  created: number,
  coreVersion: string,
): ConfigBackup {
  const devices = repos.devices.list().sort((a, b) => byText(a.id, b.id));
  const head = { format: CONFIG_BACKUP_FORMAT, version: CONFIG_BACKUP_VERSION } as const;
  return {
    ...{ ...head, created, coreVersion, house: houseOf(repos.house), assets: repos.assets.list() },
    ...{ addons: repos.addons.entries(), devices: devices.map(deviceOf) },
    strategyTargets: strategyTargetsOf(repos.strategies),
    settings: Object.fromEntries(repos.settings.entries().filter(([key]) => isBackupSetting(key))),
    ...exportUsers(repos),
    notifications: repos.notifications.all(),
  };
}

function houseOf(repo: HouseRepo): NonNullable<ConfigBackup["house"]> {
  return {
    floors: repo.floors(),
    rooms: repo.rooms(),
    circuits: repo.circuits(),
    grid: repo.grid(),
    feedIn: repo.feedIn(),
  };
}

function strategyTargetsOf(repo: StrategyRepo): BackupStrategyTarget[] {
  const key = (t: BackupStrategyTarget) => [t.addon, t.strategy, t.node];
  return repo.list().sort((a, b) => {
    const [x, y] = [key(a), key(b)];
    return byText(x[0], y[0]) || byText(x[1], y[1]) || byText(x[2], y[2]);
  });
}

function deviceOf(device: DeviceRecord): BackupDevice {
  const { provides, model, identity, identityConfirmed, ...rest } = device;
  return {
    ...rest,
    ...(provides ? { provides } : {}),
    ...(model !== null ? { model } : {}),
    ...(identity !== null ? { identity, identityConfirmed } : {}),
  };
}

/** Prüft das Backup gegen diese Installation (ohne etwas zu ändern) */
export function previewImport(target: ImportTarget, backup: ConfigBackup): ConfigImportResult {
  const { repos, box } = target;
  checkVersion(backup);
  const installed = installedAddons(repos);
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

function installedAddons(repos: ConfigRepos): Set<string> {
  return new Set(repos.addons.entries().map((addon) => addon.id));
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
/** Ergebnis des Imports mit den Hinweisen der Umwandlungen (nur fürs Log, nicht in der API) */
export type ImportOutcome = ConfigImportResult & { notes: MigrationNote[] };

export function importConfig(target: ImportTarget, backup: ConfigBackup): ImportOutcome {
  const { db, repos } = target;
  const notes: MigrationNote[] = [];
  const preview = previewImport(target, backup);
  // Wie die Vorschau: Addons dieser Installation, nicht nur die im Backup genannten
  const installed = installedAddons(repos);
  transaction(db, () => {
    // Version 1 und 2: Freigaben und Favoriten überleben das Löschen der Geräte
    const kept = backup.version < USERS_BACKUP_VERSION ? keepUserAssets(repos) : null;
    clearHouse(repos);
    writeAddons(repos, backup.addons, installed);
    repos.devices.deleteAll();
    writeDevices(repos, backup.devices, installed);
    writeStrategyTargets(repos, backup.strategyTargets ?? [], installed);
    replaceSettings(repos, backup.settings);
    writeHouse(target, backup, installed);
    // Ältere Backups wie die Migrationen 012/013
    notes.push(...moveStorageValues(db), ...splitBatteryStrategy(db));
    if (kept) restoreUserAssets(repos, kept);
    else importUsers(repos, backup);
  });
  return { ...preview, applied: true, restartRequired: true, notes };
}

/** Erst Zähler-Verweise lösen, dann Geräte, Kreise, Räume, Etagen, Netzgrenzen und Vergütung löschen */
function clearHouse(repos: ConfigRepos): void {
  repos.house.clearMeters();
  repos.assets.deleteAll();
  repos.house.deleteAll();
}

/** Version 1 über `convertSite` (wie die Migration), Version 2 direkt */
function writeHouse(target: ImportTarget, backup: ConfigBackup, installed: Set<string>): void {
  const created = new Map(
    backup.devices.filter((d) => installed.has(d.addon)).map((d) => [d.id, d.created]),
  );
  if (backup.version === 1) {
    const converted = convertSite(backup.site?.nodes ?? [], new Set(created.keys()));
    writeSiteV1(target.db, converted, created);
  } else writeHouseV2(target.repos, backup, new Set(created.keys()));
  // Mit den Geräten gelöscht; ohne Feld (ältere Backups) gelten die Vorgaben
  target.repos.notifications.restore(backup.notifications ?? []);
}

function writeHouseV2(repos: ConfigRepos, backup: ConfigBackup, devices: Set<string>): void {
  const { house, assets: repo } = repos;
  const { floors = [], rooms = [], circuits = [], grid = {}, feedIn = [] } = backup.house ?? {};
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
  // Ungültige Sätze brechen den Import ab, die Transaktion nimmt alles zurück
  house.setFeedIn(checkedFeedIn(feedIn));
  removeFromHoldLists(repo, missingHoldTargets(assets));
}

/** IDs aus „Halten, solange läuft“, die keine importierten Verbraucher sind (Addon fehlt) */
function missingHoldTargets(assets: readonly BackupAsset[]): string[] {
  const consumers = new Set(assets.filter((a) => a.function === "consumer").map((a) => a.id));
  const listed = assets.flatMap((asset) =>
    Array.isArray(asset.settings.holdWhile) ? asset.settings.holdWhile.map(String) : [],
  );
  return listed.filter((id) => !consumers.has(id));
}

/** Nur installierte Addons */
function writeAddons(repos: ConfigRepos, addons: readonly BackupAddon[], installed: Set<string>) {
  for (const addon of addons.filter((each) => installed.has(each.id)))
    repos.addons.restoreEntry(addon.id, addon.enabled, addon.settings as SettingValues);
}

/** Nur Verbindungen installierter Addons */
function writeDevices(
  repos: ConfigRepos,
  devices: readonly BackupDevice[],
  installed: Set<string>,
) {
  for (const d of devices.filter((device) => installed.has(device.addon)))
    repos.devices.insert({
      ...{ ...d, config: d.config as SettingValues },
      ...{ provides: d.provides ?? null, model: d.model ?? null },
      // Ohne Feld (ältere Backups) noch keine Kennung; die nächste Meldung gilt vorläufig
      ...{ identity: d.identity ?? null, identityConfirmed: d.identityConfirmed === true },
    });
}

/** Ersetzt die Ziele der Strategien; nur die installierter Addons */
function writeStrategyTargets(
  repos: ConfigRepos,
  targets: readonly BackupStrategyTarget[],
  installed: Set<string>,
): void {
  repos.strategies.deleteAll();
  for (const target of targets.filter((each) => installed.has(each.addon)))
    repos.strategies.save({ ...target, config: target.config as SettingValues });
}

function replaceSettings(repos: ConfigRepos, settings: Record<string, unknown>): void {
  for (const [key] of repos.settings.entries().filter(([each]) => isBackupSetting(each)))
    repos.settings.delete(key);
  for (const [key, value] of Object.entries(settings))
    if (isBackupSetting(key)) repos.settings.set(key, value);
}
