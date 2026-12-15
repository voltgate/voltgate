// Migrationen von history.db in Reihenfolge; neue Dateien hier anhängen
import type { Migration } from "../../migrate.js";
import init from "./001_init.sql?raw";
import sessions from "./002_consumer_sessions.sql?raw";

export const HISTORY_MIGRATIONS: Migration[] = [
  { version: 1, name: "001_init", sql: init },
  { version: 2, name: "002_consumer_sessions", sql: sessions },
];
