// Nummerierte SQL-Migrationen; jede läuft in einer eigenen Transaktion, Stand in schema_version.
// Eine Migration kann nach dem SQL in derselben Transaktion `up(db)` ausführen (Daten umwandeln).
import { type Database, transaction } from "./database.js";

/** Hinweis einer Migration für das Log des Cores */
export interface MigrationNote {
  level: "info" | "warn";
  msg: string;
  fields: Record<string, string | number | boolean>;
}

export interface Migration {
  version: number;
  name: string;
  sql: string;
  /** Läuft nach dem SQL in derselben Transaktion; ein Fehler rollt die ganze Migration zurück */
  up?: (db: Database) => MigrationNote[];
}

export interface MigrateResult {
  /** Angewendete Versionen */
  applied: number[];
  notes: MigrationNote[];
}

/** Bringt die Datenbank auf den neuesten Stand */
export function migrate(db: Database, migrations: Migration[]): MigrateResult {
  db.exec("CREATE TABLE IF NOT EXISTS schema_version (version INTEGER NOT NULL)");
  const current = currentVersion(db);
  const pending = [...migrations].sort((a, b) => a.version - b.version);
  assertNotNewer(current, pending.at(-1)?.version ?? 0);
  const result: MigrateResult = { applied: [], notes: [] };
  for (const migration of pending.filter((m) => m.version > current)) {
    result.notes.push(...applyMigration(db, migration));
    result.applied.push(migration.version);
  }
  return result;
}

export class NewerSchemaError extends Error {
  override name = "NewerSchemaError";
}

/** Ein fremdes, neueres Schema (z. B. nach einem Downgrade ohne Snapshot) wird nie weiterverwendet */
function assertNotNewer(current: number, latest: number): void {
  if (current <= latest) return;
  throw new NewerSchemaError(
    `Datenbank stammt von einer neueren Version (Schema ${current}, bekannt bis ${latest}); ` +
      "bitte die neuere Version installieren oder ein Backup zurückspielen",
  );
}

export function currentVersion(db: Database): number {
  const row = db.prepare("SELECT MAX(version) AS version FROM schema_version").get();
  return Number(row?.version ?? 0);
}

function applyMigration(db: Database, migration: Migration): MigrationNote[] {
  try {
    return transaction(db, () => {
      db.exec(migration.sql);
      const notes = migration.up?.(db) ?? [];
      db.prepare("INSERT INTO schema_version (version) VALUES (?)").run(migration.version);
      return notes;
    });
  } catch (err) {
    throw new Error(`Migration ${migration.name} fehlgeschlagen: ${(err as Error).message}`, {
      cause: err,
    });
  }
}
