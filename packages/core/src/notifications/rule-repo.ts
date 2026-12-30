// Meldungen je Gerät in voltgate.db (Tabelle `asset_notifications`); beim Löschen des Geräts per
// CASCADE entfernt
import type { NotificationRules, StoredNotifications } from "@voltgate/sdk/schema";
import type { Database } from "../db/database.js";

type Row = Record<string, unknown>;

export class NotificationRuleRepo {
  constructor(private readonly db: Database) {}

  find(asset: string): StoredNotifications | undefined {
    const row = this.db.prepare("SELECT * FROM asset_notifications WHERE asset = ?").get(asset);
    return row ? fromRow(row) : undefined;
  }

  all(): StoredNotifications[] {
    return this.db.prepare("SELECT * FROM asset_notifications ORDER BY asset").all().map(fromRow);
  }

  save(entry: StoredNotifications): void {
    this.db
      .prepare(
        `INSERT INTO asset_notifications (asset, rules, threshold, delay) VALUES (?, ?, ?, ?)
         ON CONFLICT (asset) DO UPDATE SET rules = excluded.rules, threshold = excluded.threshold,
         delay = excluded.delay`,
      )
      .run(entry.asset, JSON.stringify(entry.rules), entry.threshold, entry.delay);
  }

  /** Backup-Import: nur Geräte, die es gibt */
  restore(entries: readonly StoredNotifications[]): void {
    const statement = this.db.prepare(
      `INSERT OR REPLACE INTO asset_notifications (asset, rules, threshold, delay)
       SELECT ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM assets WHERE id = ?)`,
    );
    for (const { asset, rules, threshold, delay } of entries)
      statement.run(asset, JSON.stringify(rules), threshold, delay, asset);
  }

  deleteAll(): void {
    this.db.prepare("DELETE FROM asset_notifications").run();
  }
}

function fromRow(row: Row): StoredNotifications {
  return {
    asset: String(row.asset),
    rules: JSON.parse(String(row.rules)) as NotificationRules,
    threshold: row.threshold === null ? null : Number(row.threshold),
    delay: row.delay === null ? null : Number(row.delay),
  };
}
