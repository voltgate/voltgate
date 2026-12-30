// Migrationen von voltgate.db in Reihenfolge; neue Dateien hier anhängen
import type { Migration } from "../../migrate.js";
import init from "./001_init.sql?raw";
import addons from "./002_addons.sql?raw";
import devices from "./003_devices.sql?raw";
import site from "./004_site.sql?raw";
import strategies from "./005_strategies.sql?raw";
import catalogs from "./006_catalogs.sql?raw";
import houseAssets from "./007_house_assets.sql?raw";
import users from "./008_users.sql?raw";
import deviceDetection from "./009_device_detection.sql?raw";
import userDashboard from "./010_user_dashboard.sql?raw";
import deviceIdentity from "./011_device_identity.sql?raw";
import storageSettings from "./012_storage_settings.sql?raw";
import strategyBatterySplit from "./013_strategy_battery_split.sql?raw";
import assetNotifications from "./014_asset_notifications.sql?raw";
import { moveStorageValues, splitBatteryStrategy } from "../../../control/storage-migration.js";
import { migrateSite } from "../../../house/migrate-site.js";

export const VOLTGATE_MIGRATIONS: Migration[] = [
  { version: 1, name: "001_init", sql: init },
  { version: 2, name: "002_addons", sql: addons },
  { version: 3, name: "003_devices", sql: devices },
  { version: 4, name: "004_site", sql: site },
  { version: 5, name: "005_strategies", sql: strategies },
  { version: 6, name: "006_catalogs", sql: catalogs },
  { version: 7, name: "007_house_assets", sql: houseAssets, up: migrateSite },
  { version: 8, name: "008_users", sql: users },
  { version: 9, name: "009_device_detection", sql: deviceDetection },
  { version: 10, name: "010_user_dashboard", sql: userDashboard },
  { version: 11, name: "011_device_identity", sql: deviceIdentity },
  { version: 12, name: "012_storage_settings", sql: storageSettings, up: moveStorageValues },
  {
    version: 13,
    name: "013_strategy_battery_split",
    sql: strategyBatterySplit,
    up: splitBatteryStrategy,
  },
  { version: 14, name: "014_asset_notifications", sql: assetNotifications },
];
