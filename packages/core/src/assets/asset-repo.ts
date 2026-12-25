// Geräte (Assets) in voltgate.db, Tabelle `assets`
import { isRecord, type AssetFn } from "@voltgate/sdk/internal";
import type { Database } from "../db/database.js";

/** Gespeichertes Gerät; die Capability wird abgeleitet, nicht gespeichert */
export interface AssetRecord {
  id: string;
  device: string;
  function: AssetFn;
  name: string;
  icon: string | null;
  room: string | null;
  circuit: string | null;
  switchable: boolean;
  settings: Record<string, unknown>;
  sort: number;
  created: number;
}

type Row = Record<string, unknown>;

/** TEXT-Spalte: string oder NULL */
const text = (value: unknown) => (typeof value === "string" ? value : null);

export class AssetRepo {
  constructor(private readonly db: Database) {}

  list(): AssetRecord[] {
    const rows = this.db.prepare("SELECT * FROM assets ORDER BY sort, name").all() as Row[];
    return rows.map(fromRow);
  }

  find(id: string): AssetRecord | undefined {
    const row = this.db.prepare("SELECT * FROM assets WHERE id = ?").get(id) as Row | undefined;
    return row ? fromRow(row) : undefined;
  }

  byDevice(device: string): AssetRecord[] {
    return this.list().filter((asset) => asset.device === device);
  }

  insert(asset: AssetRecord): void {
    this.db
      .prepare(
        `INSERT INTO assets (id, device, function, name, icon, room, circuit, switchable, settings,
         sort, created) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(asset.id, asset.device, asset.function, ...editable(asset), asset.sort, asset.created);
  }

  update(asset: AssetRecord): void {
    this.db
      .prepare(
        `UPDATE assets SET function = ?, name = ?, icon = ?, room = ?, circuit = ?, switchable = ?,
         settings = ? WHERE id = ?`,
      )
      .run(asset.function, ...editable(asset), asset.id);
  }

  delete(id: string): void {
    this.db.prepare("DELETE FROM assets WHERE id = ?").run(id);
  }

  /** Nimmt die IDs aus „Halten, solange läuft“ (`settings.holdWhile`) aller Speicher; leere Listen entfallen */
  removeFromHoldLists(ids: readonly string[]): void {
    for (const asset of this.list().filter((each) => each.function === "storage")) {
      const list = asset.settings.holdWhile;
      if (!Array.isArray(list) || !list.some((id) => ids.includes(String(id)))) continue;
      const settings = { ...asset.settings };
      const kept = list.filter((id) => !ids.includes(String(id)));
      if (kept.length > 0) settings.holdWhile = kept;
      else delete settings.holdWhile;
      this.update({ ...asset, settings });
    }
  }

  /** Alle Geräte (Backup-Import; vorher `HouseRepo.clearMeters`) */
  deleteAll(): void {
    this.db.prepare("DELETE FROM assets").run();
  }
}

function editable(
  a: AssetRecord,
): [string, string | null, string | null, string | null, number, string] {
  return [a.name, a.icon, a.room, a.circuit, a.switchable ? 1 : 0, JSON.stringify(a.settings)];
}

function fromRow(row: Row): AssetRecord {
  const settings: unknown = JSON.parse(String(row.settings));
  return {
    ...{ id: String(row.id), device: String(row.device), function: row.function as AssetFn },
    ...{ name: String(row.name), icon: text(row.icon), room: text(row.room) },
    ...{ circuit: text(row.circuit), switchable: row.switchable === 1 },
    settings: isRecord(settings) ? settings : {},
    ...{ sort: Number(row.sort), created: Number(row.created) },
  };
}
