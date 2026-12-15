// Anmelde-Sitzungen im Cookie `voltgate_session`: 30 Tage, gleitend verlängert
import type { Clock } from "@voltgate/sdk";
import type { Database } from "../db/database.js";
import { randomToken, sha256 } from "./secret-token.js";

export const SESSION_COOKIE = "voltgate_session";
export const SESSION_TTL_MS = 30 * 24 * 3600_000;
/** Verlängert wird höchstens einmal pro Stunde, um Schreibzugriffe zu sparen */
const RENEW_AFTER_MS = 3600_000;

export class SessionStore {
  constructor(
    private readonly db: Database,
    private readonly clock: Clock,
  ) {}

  /** Legt eine Sitzung an und liefert den Cookie-Wert */
  create(userId: number): string {
    const token = randomToken();
    const now = this.clock.now();
    this.db
      .prepare("INSERT INTO auth_sessions (id, user_id, created, expires) VALUES (?, ?, ?, ?)")
      .run(sha256(token), userId, now, now + SESSION_TTL_MS);
    return token;
  }

  /** Benutzer-ID einer gültigen Sitzung; verlängert sie gleitend */
  validate(token: string): number | null {
    const id = sha256(token);
    const row = this.db.prepare("SELECT user_id, expires FROM auth_sessions WHERE id = ?").get(id);
    const now = this.clock.now();
    if (!row || Number(row.expires) <= now) return null;
    if (Number(row.expires) - now < SESSION_TTL_MS - RENEW_AFTER_MS) {
      this.db
        .prepare("UPDATE auth_sessions SET expires = ? WHERE id = ?")
        .run(now + SESSION_TTL_MS, id);
    }
    return Number(row.user_id);
  }

  delete(token: string): void {
    this.db.prepare("DELETE FROM auth_sessions WHERE id = ?").run(sha256(token));
  }

  /** Entfernt alle Sitzungen, z. B. nach einer Passwortänderung */
  deleteAll(): void {
    this.db.exec("DELETE FROM auth_sessions");
  }

  deleteExpired(): void {
    this.db.prepare("DELETE FROM auth_sessions WHERE expires <= ?").run(this.clock.now());
  }
}
