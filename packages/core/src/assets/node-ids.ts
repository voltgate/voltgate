// Kennungen der Knoten: Geräte und Stromkreise teilen sich einen Namensraum (Knoten des abgeleiteten
// Baums); `grid` (Netzknoten ohne Netz-Gerät) und `new` (Route `#/devices/new`) sind reserviert
import type { Database } from "../db/database.js";
import { uniqueSlug } from "../devices/device-store.js";

export const RESERVED_NODE_IDS: readonly string[] = ["grid", "new"];

/** Freie Kennung für ein Gerät oder einen Stromkreis aus dem Namen */
export function uniqueNodeId(db: Database, name: string): string {
  const exists = (table: string, id: string) =>
    db.prepare(`SELECT 1 FROM ${table} WHERE id = ?`).get(id) !== undefined;
  const taken = (id: string) =>
    RESERVED_NODE_IDS.includes(id) || exists("assets", id) || exists("circuits", id);
  return uniqueSlug(name, taken, "node");
}

/** Nächste Position in der gemeinsamen Reihenfolge von Geräten und Stromkreisen */
export function nextNodeSort(db: Database): number {
  const row = db
    .prepare(
      "SELECT MAX(sort) AS sort FROM (SELECT sort FROM assets UNION ALL SELECT sort FROM circuits)",
    )
    .get();
  return row?.sort === null || row?.sort === undefined ? 0 : Number(row.sort) + 1;
}
