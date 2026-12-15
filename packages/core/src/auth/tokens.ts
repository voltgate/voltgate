// API-Tokens (Bearer) mit Scope; gespeichert wird nur der sha256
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

  create(userId: number, name: string, scope: Scope): { token: string; info: TokenInfo } {
    const token = randomToken(TOKEN_PREFIX);
    const created = this.clock.now();
    const result = this.db
      .prepare(
        "INSERT INTO api_tokens (user_id, hash, scope, name, created) VALUES (?, ?, ?, ?, ?)",
      )
      .run(userId, sha256(token), scope, name, created);
    const info = { id: Number(result.lastInsertRowid), name, scope, created, lastUsed: null };
    return { token, info };
  }

  /** Scope eines gültigen Tokens oder `null` */
  verify(token: string): Scope | null {
    if (!token.startsWith(TOKEN_PREFIX)) return null;
    const row = this.db
      .prepare("SELECT id, scope, last_used FROM api_tokens WHERE hash = ?")
      .get(sha256(token));
    if (!row) return null;
    this.touch(Number(row.id), row.last_used === null ? null : Number(row.last_used));
    return row.scope as Scope;
  }

  list(): TokenInfo[] {
    const rows = this.db
      .prepare("SELECT id, name, scope, created, last_used FROM api_tokens ORDER BY id")
      .all();
    return rows.map((row) => ({
      id: Number(row.id),
      name: String(row.name),
      scope: row.scope as Scope,
      created: Number(row.created),
      lastUsed: row.last_used === null ? null : Number(row.last_used),
    }));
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
