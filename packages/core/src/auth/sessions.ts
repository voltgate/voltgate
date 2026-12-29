// Anmelde-Sitzungen im Cookie `voltgate_session`: 30 Tage, gleitend verlängert. Gespeichert wird nur
// der sha256 des Cookie-Werts; beendete Sitzungen werden gemeldet (WebSocket schließen)
import type { Clock } from "@voltgate/sdk";
import type { Listeners } from "@voltgate/sdk/internal";
import type {
  LoginSessionBrowser,
  LoginSessionDevice,
  LoginSessionEntry,
} from "@voltgate/sdk/schema";
import type { Database } from "../db/database.js";
import { listenersOf } from "../listeners.js";
import type { CoreLogger } from "../logger.js";
import { randomToken, sha256 } from "./secret-token.js";

export const SESSION_COOKIE = "voltgate_session";
export const SESSION_TTL_MS = 30 * 24 * 3600_000;
/** Verlängert wird höchstens einmal pro Stunde, um Schreibzugriffe zu sparen */
const RENEW_AFTER_MS = 3600_000;
/** `last_seen` wird höchstens alle 5 min geschrieben (SD-Karte schonen) */
export const SEEN_RESOLUTION_MS = 5 * 60_000;
/** Länge der Kurzkennung nach außen (Anfang des sha256, nie der Cookie-Wert) */
const SHORT_ID_LENGTH = 16;

/** Gerät und Browser einer Sitzung (aus dem User-Agent beim Login) */
export interface SessionMeta {
  device: string | null;
  browser: string | null;
}

export interface ValidSession extends SessionMeta {
  userId: number;
  /** sha256 des Cookie-Werts (ID in der Datenbank) */
  hash: string;
}

export type SessionsEndedListener = (hashes: string[]) => void;

const NO_META: SessionMeta = { device: null, browser: null };

export class SessionStore {
  private readonly listeners: Listeners<string[]>;

  constructor(
    private readonly db: Database,
    private readonly clock: Clock,
    logger: CoreLogger,
  ) {
    this.listeners = listenersOf(logger, "session");
  }

  /** Legt eine Sitzung an und liefert den Cookie-Wert */
  create(userId: number, meta: SessionMeta = NO_META): string {
    const token = randomToken();
    const now = this.clock.now();
    this.db
      .prepare(
        "INSERT INTO auth_sessions (id, user_id, created, expires, device, browser, last_seen) " +
          "VALUES (?, ?, ?, ?, ?, ?, ?)",
      )
      .run(sha256(token), userId, now, now + SESSION_TTL_MS, meta.device, meta.browser, now);
    return token;
  }

  /** Gültige Sitzung; verlängert sie gleitend und merkt sich die letzte Aktivität */
  validate(token: string): ValidSession | null {
    const hash = sha256(token);
    const row = this.db
      .prepare(
        "SELECT user_id, expires, device, browser, last_seen FROM auth_sessions WHERE id = ?",
      )
      .get(hash);
    const now = this.clock.now();
    if (!row || Number(row.expires) <= now) return null;
    this.touch(hash, Number(row.expires), row.last_seen === null ? 0 : Number(row.last_seen));
    const meta = { device: nullable(row.device), browser: nullable(row.browser) };
    return { userId: Number(row.user_id), hash, ...meta };
  }

  /** Gerät und Browser einer Sitzung (z. B. für die neue Sitzung nach dem Passwortwechsel) */
  meta(hash: string): SessionMeta {
    const row = this.db.prepare("SELECT device, browser FROM auth_sessions WHERE id = ?").get(hash);
    return row ? { device: nullable(row.device), browser: nullable(row.browser) } : NO_META;
  }

  /** Meldet die sha256 beendeter Sitzungen */
  onEnded(listener: SessionsEndedListener): () => void {
    return this.listeners.add(listener);
  }

  /** Gültige Sitzungen eines Benutzers, zuletzt aktive zuerst; `current` = die der Anfrage */
  list(userId: number, currentHash: string | null): LoginSessionEntry[] {
    const rows = this.db
      .prepare(
        "SELECT id, device, browser, created, last_seen FROM auth_sessions " +
          "WHERE user_id = ? AND expires > ? ORDER BY last_seen DESC, created DESC",
      )
      .all(userId, this.clock.now());
    return rows.map((row) => ({
      id: String(row.id).slice(0, SHORT_ID_LENGTH),
      device: nullable(row.device) as LoginSessionDevice | null,
      browser: nullable(row.browser) as LoginSessionBrowser | null,
      created: Number(row.created),
      lastSeen: row.last_seen === null ? null : Number(row.last_seen),
      current: row.id === currentHash,
    }));
  }

  /** Meldet eine Sitzung des Benutzers über ihre Kurzkennung ab; liefert ihren sha256 oder `null` */
  deleteById(userId: number, shortId: string): string | null {
    const row = this.db
      .prepare("SELECT id FROM auth_sessions WHERE user_id = ? AND substr(id, 1, ?) = ?")
      .get(userId, SHORT_ID_LENGTH, shortId);
    if (!row) return null;
    const hash = String(row.id);
    return this.deleteHashes([hash]) > 0 ? hash : null;
  }

  delete(token: string): void {
    this.deleteHashes([sha256(token)]);
  }

  /** Alle Sitzungen eines Benutzers, auf Wunsch außer `exceptHash`; liefert die Anzahl */
  deleteForUser(userId: number, exceptHash?: string): number {
    const rows = this.db
      .prepare("SELECT id FROM auth_sessions WHERE user_id = ? AND id != ?")
      .all(userId, exceptHash ?? "");
    return this.deleteHashes(rows.map((row) => String(row.id)));
  }

  /** Entfernt alle Sitzungen, z. B. nach dem Import eines Backups */
  deleteAll(): void {
    const rows = this.db.prepare("SELECT id FROM auth_sessions").all();
    this.deleteHashes(rows.map((row) => String(row.id)));
  }

  deleteExpired(): void {
    this.db.prepare("DELETE FROM auth_sessions WHERE expires <= ?").run(this.clock.now());
  }

  private deleteHashes(hashes: string[]): number {
    const statement = this.db.prepare("DELETE FROM auth_sessions WHERE id = ?");
    const deleted = hashes.filter((hash) => Number(statement.run(hash).changes) > 0);
    if (deleted.length > 0) this.listeners.notify(deleted);
    return deleted.length;
  }

  private touch(hash: string, expires: number, lastSeen: number): void {
    const now = this.clock.now();
    const renew = expires - now < SESSION_TTL_MS - RENEW_AFTER_MS;
    if (!renew && now - lastSeen < SEEN_RESOLUTION_MS) return;
    const nextExpires = renew ? now + SESSION_TTL_MS : expires;
    this.db
      .prepare("UPDATE auth_sessions SET expires = ?, last_seen = ? WHERE id = ?")
      .run(nextExpires, now, hash);
  }
}

function nullable(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}
