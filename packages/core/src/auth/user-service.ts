// Benutzerverwaltung (nur Admin): anlegen mit Startpasswort, ändern, zurücksetzen, löschen.
// Regeln: der letzte Admin bleibt Admin, niemand löscht sich selbst, Anmeldenamen sind eindeutig
import { HttpError } from "@voltgate/sdk/internal";
import type { UserCreateBody, UserCreated, UserInfo, UserUpdateBody } from "@voltgate/sdk/schema";
import type { CoreLogger } from "../logger.js";
import { hashPassword } from "./password.js";
import type { SessionStore } from "./sessions.js";
import { startPassword } from "./start-password.js";
import { normalizeLogin, type UserRow, type UserStore } from "./users.js";

/** Urheber einer Änderung fürs Log: Benutzer (`by=<login>`), Token (`token:<id>`) oder `cli` */
export interface Actor {
  userId: number | null;
  by: string;
}

/** Freigaben je Benutzer (`GrantStore`) */
export interface GrantSource {
  list(userId: number): string[];
  set(userId: number, assets: string[]): void;
}

export interface UserServiceDeps {
  users: UserStore;
  sessions: SessionStore;
  grants: GrantSource;
  logger: CoreLogger;
}

export class UserService {
  constructor(private readonly deps: UserServiceDeps) {}

  list(): UserInfo[] {
    return this.deps.users.list().map((user) => this.info(user));
  }

  get(id: number): UserInfo {
    return this.info(this.require(id));
  }

  /** Legt den Benutzer mit Startpasswort an; das Passwort steht nur in der Antwort */
  async create(body: UserCreateBody, actor: Actor): Promise<UserCreated> {
    this.assertLoginFree(body.login);
    const password = startPassword();
    const passwordHash = await hashPassword(password);
    this.assertLoginFree(body.login);
    const user = this.deps.users.create({ ...body, passwordHash, passwordChange: true });
    if (!user) throw new Error("Benutzer wurde nicht gespeichert");
    this.deps.logger.info("user created", { user: user.login, role: user.role, by: actor.by });
    return { user: this.info(user), password };
  }

  /** Ändert den Benutzer; verliert er die Rolle Admin, enden seine Sitzungen (auch offene Sockets) */
  update(id: number, body: UserUpdateBody, actor: Actor): UserInfo {
    const current = this.require(id);
    if (body.login !== undefined) this.assertLoginFree(body.login, id);
    const demoted = body.role === "user" && current.role === "admin";
    if (demoted) this.assertNotLastAdmin();
    this.deps.users.update(id, body);
    if (demoted) this.deps.sessions.deleteForUser(id);
    const user = this.require(id);
    this.deps.logger.info("user changed", { user: user.login, role: user.role, by: actor.by });
    return this.info(user);
  }

  /** Entfernt Benutzer, Sitzungen, Freigaben und Favoriten; Tokens bleiben */
  remove(id: number, actor: Actor): void {
    const user = this.require(id);
    if (actor.userId === id) throw new HttpError(409, "self-delete", "You cannot delete yourself");
    if (user.role === "admin") this.assertNotLastAdmin();
    this.deps.sessions.deleteForUser(id);
    this.deps.users.remove(id);
    this.deps.logger.info("user deleted", { user: user.login, by: actor.by });
  }

  /**
   * Ersetzt die Freigaben; jedes Gerät muss freigebbar sein (sonst 422 `grant-invalid`). Bei Admins
   * bleibt die Liste gespeichert, wirkt aber nicht
   */
  setGrants(id: number, assets: string[], actor: Actor, isGrantable: (asset: string) => boolean) {
    const user = this.require(id);
    const invalid = assets.find((asset) => !isGrantable(asset));
    if (invalid !== undefined) {
      throw new HttpError(422, "grant-invalid", "Device cannot be granted", { asset: invalid });
    }
    this.deps.grants.set(id, assets);
    const count = this.deps.grants.list(id).length;
    this.deps.logger.info("user grants changed", { user: user.login, count, by: actor.by });
    return this.info(user);
  }

  /** Neues Startpasswort; beendet alle Sitzungen des Benutzers */
  async resetPassword(id: number, actor: Actor): Promise<string> {
    const user = this.require(id);
    const password = startPassword();
    this.deps.users.setPassword(id, await hashPassword(password), true);
    this.deps.sessions.deleteForUser(id);
    const message = actor.by === "cli" ? "password reset from cli" : "user password reset";
    this.deps.logger.info(message, {
      user: user.login,
      ...(actor.by !== "cli" && { by: actor.by }),
    });
    return password;
  }

  private require(id: number): UserRow {
    const user = this.deps.users.get(id);
    if (!user) throw new HttpError(404, "user-not-found", "User not found", { id });
    return user;
  }

  private assertLoginFree(login: string, ownId?: number): void {
    const existing = this.deps.users.byLogin(login);
    if (existing && existing.id !== ownId) {
      throw new HttpError(409, "login-exists", "Login name is taken", {
        login: normalizeLogin(login),
      });
    }
  }

  private assertNotLastAdmin(): void {
    if (this.deps.users.admins() <= 1) {
      throw new HttpError(409, "last-admin", "The last admin must stay admin");
    }
  }

  private info(user: UserRow): UserInfo {
    const { id, name, login, role, passwordChange, lastLogin } = user;
    return { id, name, login, role, passwordChange, lastLogin, grants: this.deps.grants.list(id) };
  }
}
