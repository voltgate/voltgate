// Backup der Konfiguration (versioniertes JSON) und Ergebnis eines Imports
import Type, { type Static } from "typebox";
import { Asset } from "./asset.js";
import { Circuit, Floor, GridLimits, Room } from "./house.js";
import { SiteNode } from "./site.js";

export const CONFIG_BACKUP_FORMAT = "voltgate-config";
/**
 * Version des Export-Formats; ein Import nimmt nur bekannte Versionen an. Version 1 (bis 0.6) hat
 * den Anlagenbaum `site`, Version 2 Haus und Geräte; Version 1 wird beim Import umgewandelt.
 */
export const CONFIG_BACKUP_VERSION = 2;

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

/** Etagen, Räume, Stromkreise und Netzgrenzen */
export const BackupHouse = Type.Object({
  floors: Type.Array(Floor, { maxItems: 50 }),
  rooms: Type.Array(Room, { maxItems: 500 }),
  circuits: Type.Array(Circuit, { maxItems: 500 }),
  grid: GridLimits,
});
export type BackupHouse = Static<typeof BackupHouse>;

/** Gerät wie in der API; `capability` wird beim Import nicht gelesen */
export const BackupAsset = Type.Omit(Asset, ["capability"]);
export type BackupAsset = Static<typeof BackupAsset>;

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
  secretsReadable: Type.Boolean({
    description: "Secrets lassen sich mit diesem secret.key öffnen",
  }),
});
export type ConfigImportResult = Static<typeof ConfigImportResult>;
