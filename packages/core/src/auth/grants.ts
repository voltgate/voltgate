// Freigaben: welche Geräte ein User schalten darf, je Gerät gespeichert (Admins brauchen keine)
import type { Database } from "../db/database.js";
import { transaction } from "../db/database.js";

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
}
