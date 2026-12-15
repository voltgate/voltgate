// KV-Speicher der Addons in voltgate.db: JSON-Werte, höchstens 1 MB pro Addon (Schlüssel + Werte)
import { HttpError } from "@voltgate/sdk/internal";
import type { Database } from "../db/database.js";

export const KV_MAX_BYTES = 1024 * 1024;

export class AddonKvStore {
  constructor(
    private readonly db: Database,
    private readonly maxBytes = KV_MAX_BYTES,
  ) {}

  get(addon: string, key: string): unknown {
    const row = this.db
      .prepare("SELECT value FROM addon_kv WHERE addon = ? AND key = ?")
      .get(addon, key);
    return row ? (JSON.parse(String(row.value)) as unknown) : undefined;
  }

  /** `undefined` ist kein JSON-Wert und wird abgelehnt */
  set(addon: string, key: string, value: unknown): void {
    const text = JSON.stringify(value) as string | undefined;
    if (text === undefined) throw new HttpError(400, "kv-invalid", `Value of ${key} is not JSON`);
    const used = this.usedBytes(addon, key) + key.length + text.length;
    if (used > this.maxBytes) {
      throw new HttpError(413, "kv-full", `KV store of ${addon} exceeds ${this.maxBytes} bytes`, {
        used,
      });
    }
    this.db
      .prepare(
        "INSERT INTO addon_kv (addon, key, value) VALUES (?, ?, ?) ON CONFLICT (addon, key) DO UPDATE SET value = excluded.value",
      )
      .run(addon, key, text);
  }

  delete(addon: string, key: string): void {
    this.db.prepare("DELETE FROM addon_kv WHERE addon = ? AND key = ?").run(addon, key);
  }

  /** Belegte Bytes ohne den Eintrag `except` (der gleich ersetzt wird) */
  private usedBytes(addon: string, except: string): number {
    const row = this.db
      .prepare(
        "SELECT COALESCE(SUM(length(key) + length(value)), 0) AS used FROM addon_kv WHERE addon = ? AND key <> ?",
      )
      .get(addon, except);
    return Number(row?.used ?? 0);
  }
}
