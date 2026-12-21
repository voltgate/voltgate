// Migrationen von history.db in Reihenfolge; neue Dateien hier anhängen. Die Zeitzone des Systems
// bestimmt die Tagesgrenzen der Reparatur in 003.
import { repairEnergyDays } from "../../../history/repair.js";
import type { Migration } from "../../migrate.js";
import init from "./001_init.sql?raw";
import sessions from "./002_consumer_sessions.sql?raw";
import repairDays from "./003_repair_energy_day.sql?raw";

export function historyMigrations(timezone: string): Migration[] {
  return [
    { version: 1, name: "001_init", sql: init },
    { version: 2, name: "002_consumer_sessions", sql: sessions },
    {
      ...{ version: 3, name: "003_repair_energy_day", sql: repairDays },
      up: (db) => repairEnergyDays(db, timezone),
    },
  ];
}
