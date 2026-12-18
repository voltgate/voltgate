// API-Tokens (Bearer) mit Scope; gespeichert wird nur der sha256. Tokens sind Programme des Hauses:
// Sie gehören keinem Benutzer, `user_id` merkt sich nur, wer sie angelegt hat
import type { Clock } from "@voltgate/sdk";
import type { Scope, TokenInfo } from "@voltgate/sdk/schema";
import type { Database } from "../db/database.js";
import { randomToken, sha256 } from "./secret-token.js";

export const TOKEN_PREFIX = "voltgate_";
/** `last_used` wird höchstens einmal pro Minute geschrieben */
const LAST_USED_RESOLUTION_MS = 60_000;

export class TokenStore {
  constructor(
    private readonly db: Database,
    private readonly clock: Clock,
  ) {}

  /** `createdBy` = ID des anlegenden Benutzers (null bei einem Admin-Token ohne Sitzung) */
  create(createdBy: number | null, name: string, scope: Scope): { token: string; info: TokenInfo } {
    const token = randomToken(TOKEN_PREFIX);
    const result = this.db
      .prepare(
        "INSERT INTO api_tokens (user_id, hash, scope, name, created) VALUES (?, ?, ?, ?, ?)",
      )
      .run(createdBy, sha256(token), scope, name, this.clock.now());
    const info = this.list().find((entry) => entry.id === Number(result.lastInsertRowid));
    if (!info) throw new Error("Token wurde nicht gespeichert");
    return { token, info };
  }

  /** ID und Scope eines gültigen Tokens oder `null` */
  verify(token: string): { id: number; scope: Scope } | null {
    if (!token.startsWith(TOKEN_PREFIX)) return null;
    const row = this.db
      .prepare("SELECT id, scope, last_used FROM api_tokens WHERE hash = ?")
      .get(sha256(token));
    if (!row) return null;
    this.touch(Number(row.id), row.last_used === null ? null : Number(row.last_used));
    return { id: Number(row.id), scope: row.scope as Scope };
  }

  list(): TokenInfo[] {
    const rows = this.db
      .prepare(
        "SELECT t.id, t.name, t.scope, t.created, t.last_used, t.user_id, u.name AS user_name " +
          "FROM api_tokens t LEFT JOIN users u ON u.id = t.user_id ORDER BY t.id",
      )
      .all();
    return rows.map(toTokenInfo);
  }

  /** `false`, wenn es das Token nicht gibt */
  revoke(id: number): boolean {
    return Number(this.db.prepare("DELETE FROM api_tokens WHERE id = ?").run(id).changes) > 0;
  }

  private touch(id: number, lastUsed: number | null): void {
    const now = this.clock.now();
    if (lastUsed !== null && now - lastUsed < LAST_USED_RESOLUTION_MS) return;
    this.db.prepare("UPDATE api_tokens SET last_used = ? WHERE id = ?").run(now, id);
  }
}

function toTokenInfo(row: Record<string, unknown>): TokenInfo {
  return {
    id: Number(row.id),
    name: String(row.name),
    scope: row.scope as Scope,
    created: Number(row.created),
    lastUsed: row.last_used === null ? null : Number(row.last_used),
    createdBy:
      row.user_id === null ? null : { id: Number(row.user_id), name: String(row.user_name) },
  };
}
