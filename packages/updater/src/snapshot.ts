// DB-Snapshots für den Rollback. Läuft als Eigentümer von `dataDir` (voltgate), nie als root: so gehören alle
// Dateien voltgate, und root folgt keinem Symlink in einem Verzeichnis, das der Dienst-User kontrolliert.
import { UPDATE_DATA_SUBDIR, errorMessage } from "@voltgate/sdk/internal";
import { copyFile, mkdir, readdir, rename, rm } from "node:fs/promises";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

export const DATABASES = ["voltgate.db", "history.db"] as const;
const SNAPSHOT_PATTERN = /^(voltgate|history)\.db\.pre-(.+)$/;

export function snapshotName(db: string, version: string): string {
  return `${db}.pre-${version}`;
}

function updateDir(dataDir: string): string {
  return join(dataDir, UPDATE_DATA_SUBDIR);
}

/** `VACUUM INTO` beider Datenbanken nach `<dataDir>/update/<db>.pre-<version>` (konsistent im Betrieb) */
export async function snapshotDatabases(dataDir: string, version: string): Promise<void> {
  await mkdir(updateDir(dataDir), { recursive: true, mode: 0o750 });
  for (const db of DATABASES) {
    const target = join(updateDir(dataDir), snapshotName(db, version));
    await rm(target, { force: true });
    const conn = new DatabaseSync(join(dataDir, db));
    try {
      conn.prepare("VACUUM INTO ?").run(target);
    } catch (err) {
      throw new Error(`Snapshot von ${db} fehlgeschlagen: ${errorMessage(err)}`, { cause: err });
    } finally {
      conn.close();
    }
  }
}

/** Spielt beide Snapshots zurück (Dienst gestoppt); `-wal`/`-shm` der neuen Version werden gelöscht */
export async function restoreDatabases(dataDir: string, version: string): Promise<void> {
  for (const db of DATABASES) {
    const source = join(updateDir(dataDir), snapshotName(db, version));
    const target = join(dataDir, db);
    const tmp = `${target}.restore`;
    await copyFile(source, tmp);
    await rm(`${target}-wal`, { force: true });
    await rm(`${target}-shm`, { force: true });
    await rename(tmp, target);
  }
}

/** Löscht alle Snapshots außer denen von `keepVersion` */
export async function pruneSnapshots(dataDir: string, keepVersion: string): Promise<string[]> {
  const removed: string[] = [];
  for (const name of await readdir(updateDir(dataDir))) {
    const match = SNAPSHOT_PATTERN.exec(name);
    if (!match || match[2] === keepVersion) continue;
    await rm(join(updateDir(dataDir), name), { force: true });
    removed.push(name);
  }
  return removed;
}
