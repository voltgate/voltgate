// Freigaben: welche Geräte ein User schalten darf, je Gerät gespeichert (Admins brauchen keine)
import type { Database } from "../db/database.js";
import { transaction } from "../db/database.js";

/** Gerät eines Benutzers (Freigabe bzw. Favorit) */
export interface UserAsset {
  user: number;
  asset: string;
}

/** Bedingung beim Wiederherstellen: Gerät (1. Parameter) und Benutzer (2.) gibt es */
export const USER_AND_ASSET_EXIST =
  "EXISTS (SELECT 1 FROM assets WHERE id = ?) AND EXISTS (SELECT 1 FROM users WHERE id = ?)";

export function userAssetOf(row: Record<string, unknown>): UserAsset {
  return { user: Number(row.user_id), asset: String(row.asset_id) };
}

export class GrantStore {
  constructor(private readonly db: Database) {}

  /** Freigegebene Asset-IDs eines Benutzers, sortiert */
  list(userId: number): string[] {
    const rows = this.db
      .prepare("SELECT asset_id FROM user_grants WHERE user_id = ? ORDER BY asset_id")
      .all(userId);
    return rows.map((row) => String(row.asset_id));
  }

  /** Ersetzt die Freigaben eines Benutzers durch `assets` */
  set(userId: number, assets: string[]): void {
    transaction(this.db, () => {
      this.db.prepare("DELETE FROM user_grants WHERE user_id = ?").run(userId);
      const insert = this.db.prepare("INSERT INTO user_grants (user_id, asset_id) VALUES (?, ?)");
      for (const asset of new Set(assets)) insert.run(userId, asset);
    });
  }

  /** Alle Freigaben nach Benutzer und Gerät (Backup) */
  all(): UserAsset[] {
    const sql = "SELECT user_id, asset_id FROM user_grants ORDER BY user_id, asset_id";
    return this.db.prepare(sql).all().map(userAssetOf);
  }

  /** Schreibt Freigaben für Geräte und Benutzer, die es gibt; die übrigen entfallen */
  restore(grants: readonly UserAsset[]): void {
    const statement = this.db.prepare(
      `INSERT OR IGNORE INTO user_grants (user_id, asset_id) SELECT ?, ? WHERE ${USER_AND_ASSET_EXIST}`,
    );
    for (const { user, asset } of grants) statement.run(user, asset, asset, user);
  }

  deleteAll(): void {
    this.db.prepare("DELETE FROM user_grants").run();
  }
}
