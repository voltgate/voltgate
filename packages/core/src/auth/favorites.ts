// Favoriten je Benutzer (`user_favorites`): Reihenfolge nach dem Setzen, beim Entfernen eines
// Benutzers oder Geräts per CASCADE gelöscht
import type { Database } from "../db/database.js";

/** WS-Thema: Favoriten eines Benutzers haben sich geändert (Nutzlast `{user}`) */
export const FAVORITES_TOPIC = "favorites";

export class FavoriteStore {
  constructor(private readonly db: Database) {}

  /** Asset-IDs der Favoriten eines Benutzers in der Reihenfolge des Setzens */
  list(userId: number): string[] {
    const rows = this.db
      .prepare("SELECT asset_id FROM user_favorites WHERE user_id = ? ORDER BY sort, asset_id")
      .all(userId);
    return rows.map((row) => String(row.asset_id));
  }

  /** Setzt einen Favoriten ans Ende (höchste Reihenfolge + 1); vorhandene bleiben an ihrer Stelle */
  add(userId: number, assetId: string): void {
    this.db
      .prepare(
        `INSERT OR IGNORE INTO user_favorites (user_id, asset_id, sort)
         SELECT ?, ?, COALESCE(MAX(sort), 0) + 1 FROM user_favorites WHERE user_id = ?`,
      )
      .run(userId, assetId, userId);
  }

  /** Entfernt einen Favoriten; `false`, wenn er nicht gesetzt war */
  remove(userId: number, assetId: string): boolean {
    const result = this.db
      .prepare("DELETE FROM user_favorites WHERE user_id = ? AND asset_id = ?")
      .run(userId, assetId);
    return Number(result.changes) > 0;
  }
}
