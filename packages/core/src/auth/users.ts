// Benutzer in voltgate.db: Anmeldename (Kleinbuchstaben), Name, Rolle, Passwort-Hash
import type { Clock } from "@voltgate/sdk";
import type { UserRole } from "@voltgate/sdk/schema";
import type { Database } from "../db/database.js";

export interface UserRow {
  id: number;
  name: string;
  login: string;
  role: UserRole;
  passwordHash: string;
  /** Startpasswort: Sitzungen nur lesend bis zum Wechsel */
  passwordChange: boolean;
  lastLogin: number | null;
  created: number;
}

export interface NewUser {
  name: string;
  login: string;
  role: UserRole;
  passwordHash: string;
  passwordChange: boolean;
}

export type UserChanges = Partial<Pick<UserRow, "name" | "login" | "role">>;

const COLUMNS = "id, name, login, role, password_hash, password_change, last_login, created";

/** Anmeldenamen werden in Kleinbuchstaben gespeichert und verglichen */
export function normalizeLogin(login: string): string {
  return login.trim().toLowerCase();
}

export class UserStore {
  constructor(
    private readonly db: Database,
    private readonly clock: Clock,
  ) {}

  list(): UserRow[] {
    return this.db.prepare(`SELECT ${COLUMNS} FROM users ORDER BY id`).all().map(toUser);
  }

  get(id: number): UserRow | undefined {
    const row = this.db.prepare(`SELECT ${COLUMNS} FROM users WHERE id = ?`).get(id);
    return row ? toUser(row) : undefined;
  }

  byLogin(login: string): UserRow | undefined {
    const row = this.db
      .prepare(`SELECT ${COLUMNS} FROM users WHERE login = ?`)
      .get(normalizeLogin(login));
    return row ? toUser(row) : undefined;
  }

  count(): number {
    return Number(this.db.prepare("SELECT COUNT(*) AS n FROM users").get()?.n ?? 0);
  }

  admins(): number {
    const row = this.db.prepare("SELECT COUNT(*) AS n FROM users WHERE role = 'admin'").get();
    return Number(row?.n ?? 0);
  }

  /** Ältester Admin (zuerst angelegt): Ziel von `reset-password` ohne Angabe, Favoriten anonym */
  oldestAdmin(): UserRow | undefined {
    const sql = `SELECT ${COLUMNS} FROM users WHERE role = 'admin' ORDER BY created, id LIMIT 1`;
    const row = this.db.prepare(sql).get();
    return row ? toUser(row) : undefined;
  }

  /** Legt einen Benutzer an; `onlyIfEmpty` nur, solange es keinen gibt (Setup) */
  create(user: NewUser, onlyIfEmpty = false): UserRow | undefined {
    const guard = onlyIfEmpty ? "WHERE NOT EXISTS (SELECT 1 FROM users)" : "";
    const id = this.insert(user, this.clock.now(), guard);
    return id === null ? undefined : this.get(id);
  }

  /** Benutzer aus einem Backup (mit Hash und Anlagedatum); liefert die neue ID */
  restore(user: NewUser & { created: number }): number {
    const id = this.insert(user, user.created, "");
    if (id === null) throw new Error(`User ${user.login} not restored`);
    return id;
  }

  /** Alle Benutzer; Freigaben und Favoriten folgen per CASCADE */
  deleteAll(): void {
    this.db.prepare("DELETE FROM users").run();
  }

  update(id: number, changes: UserChanges): void {
    const current = this.get(id);
    if (!current) return;
    const next = { ...current, ...changes };
    this.db
      .prepare("UPDATE users SET name = ?, login = ?, role = ? WHERE id = ?")
      .run(next.name, normalizeLogin(next.login), next.role, id);
  }

  remove(id: number): boolean {
    return Number(this.db.prepare("DELETE FROM users WHERE id = ?").run(id).changes) > 0;
  }

  setPassword(id: number, passwordHash: string, passwordChange: boolean): void {
    this.db
      .prepare("UPDATE users SET password_hash = ?, password_change = ? WHERE id = ?")
      .run(passwordHash, passwordChange ? 1 : 0, id);
  }

  touchLogin(id: number): void {
    this.db.prepare("UPDATE users SET last_login = ? WHERE id = ?").run(this.clock.now(), id);
  }

  /** Neue ID oder `null`, wenn `guard` das Anlegen verhindert hat */
  private insert(user: NewUser, created: number, guard: string): number | null {
    const result = this.db
      .prepare(
        "INSERT INTO users (name, login, role, password_hash, password_change, created) " +
          `SELECT ?, ?, ?, ?, ?, ? ${guard}`,
      )
      .run(...values(user), created);
    return Number(result.changes) === 0 ? null : Number(result.lastInsertRowid);
  }
}

function values(user: NewUser) {
  const { name, login, role, passwordHash, passwordChange } = user;
  return [name, normalizeLogin(login), role, passwordHash, passwordChange ? 1 : 0] as const;
}

function toUser(row: Record<string, unknown>): UserRow {
  return {
    id: Number(row.id),
    name: String(row.name),
    login: String(row.login),
    role: row.role as UserRole,
    passwordHash: String(row.password_hash),
    passwordChange: Number(row.password_change) === 1,
    lastLogin: row.last_login === null ? null : Number(row.last_login),
    created: Number(row.created),
  };
}
