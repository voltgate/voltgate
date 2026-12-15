// Snapshot von history.db (Messreihen und Sitzungen): `VACUUM INTO` in eine temporäre Datei, die
// nach dem Download gelöscht wird
import { errorMessage } from "@voltgate/sdk/internal";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Database } from "../db/database.js";

export interface Snapshot {
  path: string;
  /** Löscht die temporäre Datei samt Verzeichnis */
  remove(): Promise<void>;
}

export async function historySnapshot(db: Database): Promise<Snapshot> {
  const dir = await mkdtemp(join(tmpdir(), "voltgate-history-"));
  const path = join(dir, "history.db");
  try {
    db.prepare("VACUUM INTO ?").run(path);
  } catch (err) {
    await rm(dir, { recursive: true, force: true });
    throw new Error(`History snapshot failed: ${errorMessage(err)}`, { cause: err });
  }
  return { path, remove: () => rm(dir, { recursive: true, force: true }) };
}
