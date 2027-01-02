// Backup der Konfiguration (versioniertes JSON) und Ergebnis eines Imports
import Type, { type Static } from "typebox";
import { Login, Scope, UserName, UserRole } from "./api/auth.js";
import { DashboardLayoutPatch } from "./api/dashboard.js";
import { DetectedProvides, DeviceIdentityValue, DeviceModel } from "./api/devices.js";
import { Asset } from "./asset.js";
import { StoredNotifications } from "./notifications.js";
import { Circuit, FeedInRate, Floor, GridLimits, Room } from "./house.js";
import { SiteNode } from "./site.js";

export const CONFIG_BACKUP_FORMAT = "voltgate-config";
/**
 * Version des Export-Formats; ein Import nimmt nur bekannte Versionen an. Version 1 (bis 0.6) hat
 * den Anlagenbaum `site`, Version 2 Haus und Geräte, Version 3 dazu Benutzer, Freigaben, Favoriten
 * und Tokens; Version 1 wird beim Import umgewandelt.
 */
export const CONFIG_BACKUP_VERSION = 3;

const Values = Type.Record(Type.String(), Type.Unknown());

export const BackupAddon = Type.Object({
  id: Type.String(),
  version: Type.String(),
  enabled: Type.Boolean(),
  settings: Values,
});
export type BackupAddon = Static<typeof BackupAddon>;

export const BackupDevice = Type.Object({
  id: Type.String({ minLength: 1, maxLength: 63 }),
  addon: Type.String(),
  type: Type.String(),
  name: Type.String(),
  config: Values,
  enabled: Type.Boolean(),
  created: Type.Number(),
  /** Beim Test erkannte Capabilities; fehlt = unbekannt */
  provides: Type.Optional(DetectedProvides),
  model: Type.Optional(DeviceModel),
  /** Gespeicherte Kennung des Geräts; fehlt = noch keine */
  identity: Type.Optional(DeviceIdentityValue),
  /** Kennung aus einem Verbindungstest bestätigt; fehlt = vorläufig */
  identityConfirmed: Type.Optional(Type.Boolean()),
});
export type BackupDevice = Static<typeof BackupDevice>;

/** Config einer Strategie für einen Knoten (Tabelle `strategy_targets`) */
export const BackupStrategyTarget = Type.Object({
  addon: Type.String(),
  strategy: Type.String(),
  node: Type.String(),
  enabled: Type.Boolean(),
  config: Values,
});
export type BackupStrategyTarget = Static<typeof BackupStrategyTarget>;

/** Etagen, Räume, Stromkreise, Netzgrenzen und Vergütung für Einspeisung */
export const BackupHouse = Type.Object({
  floors: Type.Array(Floor, { maxItems: 50 }),
  rooms: Type.Array(Room, { maxItems: 500 }),
  circuits: Type.Array(Circuit, { maxItems: 500 }),
  grid: GridLimits,
  /** Fehlt in älteren Backups = keine Vergütung eingetragen */
  feedIn: Type.Optional(Type.Array(FeedInRate, { maxItems: 50 })),
});
export type BackupHouse = Static<typeof BackupHouse>;

/** Gerät wie in der API; `capability` wird beim Import nicht gelesen */
export const BackupAsset = Type.Omit(Asset, ["capability"]);
export type BackupAsset = Static<typeof BackupAsset>;

/** Benutzer mit scrypt-Hash des Passworts; ohne Sitzungen und `lastLogin` */
export const BackupUser = Type.Object({
  login: Login,
  name: UserName,
  role: UserRole,
  /** `scrypt$N$r$p$salt$hash`; ein fremdes Format lässt keine Anmeldung zu */
  passwordHash: Type.String({ minLength: 1, maxLength: 512 }),
  passwordChange: Type.Boolean(),
  created: Type.Number(),
});
export type BackupUser = Static<typeof BackupUser>;

/** Freigabe bzw. Favorit: Anmeldename → Gerät */
export const BackupUserAsset = Type.Object({
  user: Login,
  asset: Type.String({ minLength: 1, maxLength: 64 }),
});
export type BackupUserAsset = Static<typeof BackupUserAsset>;

/** Anordnung der Übersicht eines Benutzers (Anmeldename) */
export const BackupDashboard = Type.Object({ user: Login, layout: DashboardLayoutPatch });
export type BackupDashboard = Static<typeof BackupDashboard>;

/** API-Token mit sha256 (Hex); `createdBy` = Anmeldename oder null */
export const BackupToken = Type.Object({
  name: Type.String({ minLength: 1, maxLength: 80 }),
  scope: Scope,
  hash: Type.String({ pattern: "^[0-9a-f]{64}$" }),
  createdBy: Type.Union([Login, Type.Null()]),
  created: Type.Number(),
});
export type BackupToken = Static<typeof BackupToken>;

/** Secrets in Addon-Settings und Gerätekonfigurationen bleiben mit `secret.key` verschlüsselt */
export const ConfigBackup = Type.Object({
  format: Type.Literal(CONFIG_BACKUP_FORMAT),
  version: Type.Integer({ minimum: 1 }),
  created: Type.Number(),
  coreVersion: Type.String(),
  /** Nur Version 1: alter Anlagenbaum */
  site: Type.Optional(Type.Object({ nodes: Type.Array(SiteNode, { maxItems: 500 }) })),
  /** Ab Version 2 */
  house: Type.Optional(BackupHouse),
  /** Ab Version 2 */
  assets: Type.Optional(Type.Array(BackupAsset, { maxItems: 2000 })),
  addons: Type.Array(BackupAddon, { maxItems: 500 }),
  devices: Type.Array(BackupDevice, { maxItems: 2000 }),
  strategyTargets: Type.Optional(Type.Array(BackupStrategyTarget, { maxItems: 2000 })),
  settings: Values,
  /** Ab Version 3; die Datei enthält damit Hashes von Passwörtern und Tokens */
  users: Type.Optional(Type.Array(BackupUser, { maxItems: 200 })),
  /** Ab Version 3 */
  grants: Type.Optional(Type.Array(BackupUserAsset, { maxItems: 20000 })),
  /** Ab Version 3, je Benutzer in der Reihenfolge des Setzens */
  favorites: Type.Optional(Type.Array(BackupUserAsset, { maxItems: 20000 })),
  /** Ab Version 3 */
  tokens: Type.Optional(Type.Array(BackupToken, { maxItems: 500 })),
  /** Ab Version 3 (ab 0.14), Anordnung der Übersicht je Benutzer */
  dashboards: Type.Optional(Type.Array(BackupDashboard, { maxItems: 200 })),
  /** Ab Version 3 (ab 0.29), Benachrichtigungen je Gerät; ohne gelten die Vorgaben */
  notifications: Type.Optional(Type.Array(StoredNotifications, { maxItems: 2000 })),
});
export type ConfigBackup = Static<typeof ConfigBackup>;

export const ConfigImportQuery = Type.Object({
  preview: Type.Optional(Type.Boolean({ description: "Nur prüfen, nichts ändern" })),
});
export type ConfigImportQuery = Static<typeof ConfigImportQuery>;

export const ConfigImportResult = Type.Object({
  applied: Type.Boolean(),
  /** Die Dienste lesen die Konfiguration beim Start; ein Neustart übernimmt sie */
  restartRequired: Type.Boolean(),
  assets: Type.Integer({ description: "Geräte, die übernommen werden" }),
  circuits: Type.Integer({ description: "Stromkreise, die übernommen werden" }),
  dropped: Type.Array(Type.String(), {
    description: "Geräte bzw. Knoten (Version 1) ohne übernommene Verbindung",
  }),
  devices: Type.Integer({ description: "Verbindungen, die übernommen werden" }),
  skippedDevices: Type.Array(Type.String(), { description: "Verbindungen fehlender Addons" }),
  addons: Type.Array(Type.String(), { description: "Installierte Addons aus dem Backup" }),
  missingAddons: Type.Array(Type.Object({ id: Type.String(), version: Type.String() })),
  settings: Type.Array(Type.String(), { description: "Schlüssel der übernommenen Einstellungen" }),
  users: Type.Union([Type.Integer(), Type.Null()], {
    description: "Benutzer, die übernommen werden; null = Benutzer bleiben (Version 1 und 2)",
  }),
  tokens: Type.Union([Type.Integer(), Type.Null()], {
    description: "API-Tokens, die übernommen werden; null = Tokens bleiben (Version 1 und 2)",
  }),
  secretsReadable: Type.Boolean({
    description: "Secrets lassen sich mit diesem secret.key öffnen",
  }),
});
export type ConfigImportResult = Static<typeof ConfigImportResult>;
