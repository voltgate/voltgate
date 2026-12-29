// Benutzer, Login, Sitzungen und Tokens; ermittelt Stufe, Benutzer und Freigaben einer Anfrage
import type { Clock } from "@voltgate/sdk";
import { HttpError, type Listeners } from "@voltgate/sdk/internal";
import type { Scope, SessionInfo, SessionUser, SetupBody } from "@voltgate/sdk/schema";
import type { Database } from "../db/database.js";
import type { SettingsRepo } from "../db/settings-repo.js";
import { listenersOf } from "../listeners.js";
import type { CoreLogger } from "../logger.js";
import { DashboardStore } from "./dashboards.js";
import { FavoriteStore } from "./favorites.js";
import { GrantStore } from "./grants.js";
import { hashPassword, verifyPassword } from "./password.js";
import { LoginRateLimiter, loginKey } from "./rate-limit.js";
import { randomToken } from "./secret-token.js";
import { type SessionMeta, SessionStore } from "./sessions.js";
import { TokenStore } from "./tokens.js";
import { type Actor, UserService } from "./user-service.js";
import { type UserRow, UserStore } from "./users.js";

const PUBLIC_READ_KEY = "security.publicRead";

export interface Credentials {
  session?: string;
  bearer?: string;
}

/** Geräte, die eine Anfrage schalten darf: alle (mit Erlaubnis) oder die freigegebenen */
export type Switchable = "all" | string[];

export interface RequestAuth extends SessionInfo {
  /** Zugang über Cookie (für die Origin-Prüfung) */
  viaSession: boolean;
  /** Startpasswort: nur lesen, bis ein eigenes Passwort gesetzt ist */
  mustChange: boolean;
  switchable: Switchable;
  /** sha256 der Sitzung, null ohne Sitzung */
  sessionId: string | null;
  /** ID des API-Tokens, null ohne Token (nur intern) */
  tokenId: number | null;
  /** Urheber fürs Log, null ohne Anmeldung */
  actor: Actor | null;
}

export interface AuthServiceDeps {
  db: Database;
  clock: Clock;
  settings: SettingsRepo;
  logger: CoreLogger;
}

export class AuthService {
  readonly sessions: SessionStore;
  readonly tokens: TokenStore;
  readonly limiter: LoginRateLimiter;
  readonly users: UserStore;
  readonly grants: GrantStore;
  readonly favorites: FavoriteStore;
  readonly dashboards: DashboardStore;
  /** Benutzerverwaltung mit ihren Regeln */
  readonly accounts: UserService;
  private readonly publicReadOff: Listeners;
  private readonly settings: SettingsRepo;
  private readonly logger: CoreLogger;
  private dummyHash?: Promise<string>;

  constructor(deps: AuthServiceDeps) {
    const { db, clock, logger } = deps;
    this.settings = deps.settings;
    this.logger = logger;
    this.publicReadOff = listenersOf(logger, "public read");
    this.sessions = new SessionStore(db, clock, logger);
    this.tokens = new TokenStore(db, clock, logger);
    this.limiter = new LoginRateLimiter(clock);
    this.users = new UserStore(db, clock);
    this.grants = new GrantStore(db);
    this.favorites = new FavoriteStore(db);
    this.dashboards = new DashboardStore(db);
    const { users, sessions, grants } = this;
    this.accounts = new UserService({ users, sessions, grants, logger });
  }

  setupRequired(): boolean {
    return this.users.count() === 0;
  }

  get publicRead(): boolean {
    return this.settings.get(PUBLIC_READ_KEY, true);
  }

  set publicRead(value: boolean) {
    this.settings.set(PUBLIC_READ_KEY, value);
    this.publicReadChanged();
  }

  /** Lesen ohne Anmeldung kann sich geändert haben (Einstellung, Import): meldet, wenn es aus ist */
  publicReadChanged(): void {
    if (!this.publicRead) this.publicReadOff.notify();
  }

  onPublicReadOff(listener: () => void): () => void {
    return this.publicReadOff.add(listener);
  }

  /** Legt den ersten Admin an (nur solange es keinen Benutzer gibt) und meldet ihn an */
  async setup(body: SetupBody, meta?: SessionMeta): Promise<{ token: string; user: UserRow }> {
    if (!this.setupRequired()) throw setupDone();
    const passwordHash = await hashPassword(body.password);
    const fields = { name: body.name, login: body.login, role: "admin" as const };
    const user = this.users.create({ ...fields, passwordHash, passwordChange: false }, true);
    if (!user) throw setupDone();
    return { token: this.sessions.create(user.id, meta), user };
  }

  /**
   * Prüft Anmeldename und Passwort (Sperre je Client und je Name) und liefert den Cookie-Wert.
   * Unbekannter Name und falsches Passwort ergeben dieselbe Antwort in derselben Zeit.
   */
  async login(
    login: string,
    password: string,
    client: string,
    meta?: SessionMeta,
  ): Promise<{ token: string; user: UserRow }> {
    const keys = [client, loginKey(login)];
    const release = this.limiter.reserve(keys);
    try {
      if (this.setupRequired()) throw new HttpError(409, "setup-required", "No user exists yet");
      const user = await this.verifiedUser(login, password, keys);
      this.limiter.recordSuccess(keys);
      this.users.touchLogin(user.id);
      return { token: this.sessions.create(user.id, meta), user };
    } finally {
      release();
    }
  }

  /** Benutzer mit passendem Passwort; sonst Fehlversuch zählen und 401 */
  private async verifiedUser(login: string, password: string, keys: string[]): Promise<UserRow> {
    const user = this.users.byLogin(login);
    const valid = await verifyPassword(password, user?.passwordHash ?? (await this.dummy()));
    if (user && valid) return user;
    this.limiter.recordFailure(keys);
    // Unbekannte Namen nicht ins Log: oft ist es ein ins Namensfeld getipptes Passwort
    this.logger.warn("login failed", { login: user?.login ?? "?" });
    throw new HttpError(401, "invalid-credentials", "Wrong login or password");
  }

  /**
   * Ändert das Passwort (`current` nur nach einem Startpasswort nicht nötig), beendet die übrigen
   * Sitzungen des Benutzers und liefert eine neue mit Gerät und Browser der laufenden
   */
  async changePassword(
    request: { userId: number; sessionId: string | null; client: string },
    current: string | undefined,
    next: string,
  ): Promise<string> {
    const user = this.users.get(request.userId);
    if (!user) throw new HttpError(401, "unauthorized", "Login required");
    if (!user.passwordChange) await this.verifyCurrent(user, current, request.client);
    this.users.setPassword(user.id, await hashPassword(next), false);
    const meta = request.sessionId ? this.sessions.meta(request.sessionId) : undefined;
    this.sessions.deleteForUser(user.id);
    return this.sessions.create(user.id, meta);
  }

  /** Beendet eine eigene Sitzung über ihre Kurzkennung; `true`, wenn es die laufende war */
  endSession(user: Pick<SessionUser, "id" | "login">, current: string, shortId: string): boolean {
    const ended = this.sessions.deleteById(user.id, shortId);
    if (!ended) throw new HttpError(404, "session-not-found", "Session not found");
    const own = ended === current;
    this.logger.info("sessions ended", { user: user.login, count: 1, own });
    return own;
  }

  /** Beendet alle eigenen Sitzungen außer der laufenden; liefert ihre Zahl */
  endOtherSessions(user: Pick<SessionUser, "id" | "login">, current: string): number {
    const count = this.sessions.deleteForUser(user.id, current);
    this.logger.info("sessions ended", { user: user.login, count, own: false });
    return count;
  }

  /** Widerruft ein API-Token; `by` ist der Urheber fürs Log */
  revokeToken(id: number, by: string | undefined): void {
    if (!this.tokens.revoke(id)) throw new HttpError(404, "not-found", "Token not found");
    this.logger.info("api token revoked", { id, by });
  }

  /** Stufe, Benutzer und Freigaben einer Anfrage; die Rolle wird je Anfrage gelesen */
  resolve(credentials: Credentials): RequestAuth {
    if (credentials.bearer !== undefined) return this.resolveToken(credentials.bearer);
    const session = credentials.session ? this.sessions.validate(credentials.session) : null;
    const user = session ? this.users.get(session.userId) : undefined;
    if (session && user) return this.sessionAuth(user, session.hash);
    const scope: Scope | null = this.publicRead && !this.setupRequired() ? "read" : null;
    return { ...ANONYMOUS, scope };
  }

  /**
   * `voltgate reset-password [anmeldename]`: neues Startpasswort (ohne Angabe für den ältesten
   * Admin), Sitzungen des Benutzers beendet; `null`, solange das Setup offen ist
   */
  async resetPassword(login?: string): Promise<{ login: string; password: string } | null> {
    if (this.setupRequired()) return null;
    const user = login === undefined ? this.users.oldestAdmin() : this.users.byLogin(login);
    if (!user) throw new HttpError(404, "user-not-found", "User not found", { login });
    const password = await this.accounts.resetPassword(user.id, { userId: null, by: "cli" });
    return { login: user.login, password };
  }

  private async verifyCurrent(user: UserRow, current: string | undefined, client: string) {
    const release = this.limiter.reserve([client]);
    try {
      if (current !== undefined && (await verifyPassword(current, user.passwordHash))) return;
      this.limiter.recordFailure([client]);
      throw new HttpError(403, "invalid-credentials", "Current password is wrong");
    } finally {
      release();
    }
  }

  private resolveToken(bearer: string): RequestAuth {
    const token = this.tokens.verify(bearer);
    if (!token) return { ...ANONYMOUS, scope: null };
    const switchable: Switchable = token.scope === "read" ? [] : "all";
    const actor = { userId: null, by: `token:${token.id}` };
    const access = { authenticated: true, scope: token.scope, switchable };
    return { ...ANONYMOUS, ...access, tokenId: token.id, actor };
  }

  private sessionAuth(user: UserRow, sessionId: string): RequestAuth {
    const mustChange = user.passwordChange;
    const admin = user.role === "admin" && !mustChange;
    const switchable: Switchable = admin ? "all" : mustChange ? [] : this.grants.list(user.id);
    return {
      ...{ authenticated: true, scope: admin ? "admin" : "read", user: sessionUser(user) },
      ...{ viaSession: true, mustChange, switchable, sessionId, tokenId: null },
      actor: { userId: user.id, by: user.login },
    };
  }

  /** Hash eines Zufallswerts, gegen den ein unbekannter Name geprüft wird (gleiche Laufzeit) */
  private dummy(): Promise<string> {
    this.dummyHash ??= hashPassword(randomToken());
    return this.dummyHash;
  }
}

const ANONYMOUS: Omit<RequestAuth, "scope"> = {
  ...{ authenticated: false, user: null, viaSession: false, mustChange: false },
  ...{ switchable: [], sessionId: null, tokenId: null, actor: null },
};

export function sessionUser(user: UserRow): SessionUser {
  const { id, name, login, role, passwordChange } = user;
  return { id, name, login, role, passwordChange };
}

function setupDone(): HttpError {
  return new HttpError(409, "setup-done", "Setup is already done");
}
