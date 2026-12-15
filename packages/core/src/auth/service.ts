// Admin-Passwort, Login, Sitzungen und Tokens; ermittelt die Stufe einer Anfrage
import type { Clock } from "@voltgate/sdk";
import { HttpError } from "@voltgate/sdk/internal";
import type { Scope, SessionInfo } from "@voltgate/sdk/schema";
import type { Database } from "../db/database.js";
import type { SettingsRepo } from "../db/settings-repo.js";
import { hashPassword, verifyPassword } from "./password.js";
import { LoginRateLimiter } from "./rate-limit.js";
import { SessionStore } from "./sessions.js";
import { TokenStore } from "./tokens.js";

/** Es gibt genau einen Admin; die ID steht schon im Datenmodell (Entscheidung 13) */
export const ADMIN_ID = 1;
const PUBLIC_READ_KEY = "security.publicRead";

export interface Credentials {
  session?: string;
  bearer?: string;
}

export interface RequestAuth extends SessionInfo {
  /** Zugang über Cookie (für die Origin-Prüfung) */
  viaSession: boolean;
}

export class AuthService {
  readonly sessions: SessionStore;
  readonly tokens: TokenStore;
  readonly limiter: LoginRateLimiter;

  constructor(
    private readonly db: Database,
    private readonly clock: Clock,
    private readonly settings: SettingsRepo,
  ) {
    this.sessions = new SessionStore(db, clock);
    this.tokens = new TokenStore(db, clock);
    this.limiter = new LoginRateLimiter(clock);
  }

  setupRequired(): boolean {
    return !this.passwordHash();
  }

  get publicRead(): boolean {
    return this.settings.get(PUBLIC_READ_KEY, true);
  }

  set publicRead(value: boolean) {
    this.settings.set(PUBLIC_READ_KEY, value);
  }

  /** Setzt das erste Passwort (nur solange keins existiert) und meldet an */
  async setup(password: string): Promise<string> {
    const hash = await hashPassword(password);
    const result = this.db
      .prepare("INSERT OR IGNORE INTO users (id, password_hash, created) VALUES (?, ?, ?)")
      .run(ADMIN_ID, hash, this.clock.now());
    if (Number(result.changes) === 0) {
      throw new HttpError(409, "setup-done", "Admin password is already set");
    }
    return this.sessions.create(ADMIN_ID);
  }

  /** Prüft das Passwort (mit Sperre pro Client) und liefert den Cookie-Wert der Sitzung */
  async login(password: string, client: string): Promise<string> {
    this.limiter.check(client);
    const hash = this.passwordHash();
    if (!hash) throw new HttpError(409, "setup-required", "Admin password is not set yet");
    if (!(await verifyPassword(password, hash))) {
      this.limiter.recordFailure(client);
      throw new HttpError(401, "invalid-credentials", "Wrong password");
    }
    this.limiter.recordSuccess(client);
    return this.sessions.create(ADMIN_ID);
  }

  /** Ändert das Passwort, beendet alle Sitzungen und liefert eine neue */
  async changePassword(current: string, next: string, client: string): Promise<string> {
    this.limiter.check(client);
    const hash = this.passwordHash();
    if (!hash || !(await verifyPassword(current, hash))) {
      this.limiter.recordFailure(client);
      throw new HttpError(403, "invalid-credentials", "Current password is wrong");
    }
    const nextHash = await hashPassword(next);
    this.db.prepare("UPDATE users SET password_hash = ? WHERE id = ?").run(nextHash, ADMIN_ID);
    this.sessions.deleteAll();
    return this.sessions.create(ADMIN_ID);
  }

  /** Stufe einer Anfrage: Token-Scope, Sitzung = admin, sonst `read` bei publicRead */
  resolve(credentials: Credentials): RequestAuth {
    if (credentials.bearer !== undefined) {
      const scope = this.tokens.verify(credentials.bearer);
      return { authenticated: scope !== null, scope, viaSession: false };
    }
    if (credentials.session && this.sessions.validate(credentials.session) !== null) {
      return { authenticated: true, scope: "admin", viaSession: true };
    }
    const scope: Scope | null = this.publicRead && !this.setupRequired() ? "read" : null;
    return { authenticated: false, scope, viaSession: false };
  }

  /** `voltgate reset-password`: Admin, Sitzungen und Tokens entfernen; danach ist das Setup offen */
  resetAdmin(): void {
    this.db.prepare("DELETE FROM users WHERE id = ?").run(ADMIN_ID);
  }

  private passwordHash(): string | undefined {
    const row = this.db.prepare("SELECT password_hash FROM users WHERE id = ?").get(ADMIN_ID);
    return row ? String(row.password_hash) : undefined;
  }
}
