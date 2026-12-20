// Einstellungen als JSON-Werte in der Tabelle `settings`
import type { Database } from "./database.js";

export class SettingsRepo {
  constructor(private readonly db: Database) {}

  /** Wert zum Schlüssel oder `fallback`, wenn er fehlt */
  get<T>(key: string, fallback: T): T {
    const row = this.db.prepare("SELECT value FROM settings WHERE key = ?").get(key);
    return row ? (JSON.parse(String(row.value)) as T) : fallback;
  }

  set(key: string, value: unknown): void {
    this.db
      .prepare(
        "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value",
      )
      .run(key, JSON.stringify(value));
  }

  /** Alle Schlüssel mit ihren Werten, nach Schlüssel */
  entries(): [string, unknown][] {
    const rows = this.db.prepare("SELECT key, value FROM settings ORDER BY key").all();
    return rows.map((row) => [String(row.key), JSON.parse(String(row.value)) as unknown]);
  }

  delete(key: string): void {
    this.db.prepare("DELETE FROM settings WHERE key = ?").run(key);
  }
}
