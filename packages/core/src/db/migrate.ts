// Nummerierte SQL-Migrationen; jede läuft in einer eigenen Transaktion, Stand in schema_version
import { type Database, transaction } from "./database.js";

export interface Migration {
  version: number;
  name: string;
  sql: string;
}

/** Bringt die Datenbank auf den neuesten Stand; liefert die angewendeten Versionen */
export function migrate(db: Database, migrations: Migration[]): number[] {
  db.exec("CREATE TABLE IF NOT EXISTS schema_version (version INTEGER NOT NULL)");
  const current = currentVersion(db);
  const pending = [...migrations].sort((a, b) => a.version - b.version);
  assertNotNewer(current, pending.at(-1)?.version ?? 0);
  const applied: number[] = [];
  for (const migration of pending.filter((m) => m.version > current)) {
    applyMigration(db, migration);
    applied.push(migration.version);
  }
  return applied;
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

function applyMigration(db: Database, migration: Migration): void {
  try {
    transaction(db, () => {
      db.exec(migration.sql);
      db.prepare("INSERT INTO schema_version (version) VALUES (?)").run(migration.version);
    });
  } catch (err) {
    throw new Error(`Migration ${migration.name} fehlgeschlagen: ${(err as Error).message}`, {
      cause: err,
    });
  }
}
