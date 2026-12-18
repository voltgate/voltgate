// Benutzer, Freigaben, Favoriten und API-Tokens im Backup (ab Version 3). Die Datei enthält damit
// die Hashes von Passwörtern und Tokens, nie Sitzungen. Der Import ersetzt Benutzer und Tokens und
// beendet alle Sitzungen; Freigaben und Favoriten auf unbekannte Geräte oder Benutzer entfallen.
// Version 1 und 2 lassen Benutzer und Tokens unverändert und behalten Freigaben und Favoriten für
// Geräte, die es nach dem Import noch gibt.
import { HttpError } from "@voltgate/sdk/internal";
import type {
  BackupToken,
  BackupUser,
  BackupUserAsset,
  ConfigBackup,
  UserRole,
} from "@voltgate/sdk/schema";
import type { SessionStore } from "../auth/sessions.js";
import type { Database } from "../db/database.js";

type Row = Record<string, unknown>;

/** Erste Version mit Benutzern und Tokens */
export const USERS_BACKUP_VERSION = 3;

export type UsersBackup = Required<Pick<ConfigBackup, "users" | "grants" | "favorites" | "tokens">>;

export function exportUsers(db: Database): UsersBackup {
  const rows = db.prepare("SELECT * FROM users ORDER BY id").all() as Row[];
  const logins = new Map(rows.map((row) => [Number(row.id), String(row.login)]));
  return {
    users: rows.map(userOf),
    grants: userAssetsOf(
      db,
      "SELECT user_id, asset_id FROM user_grants ORDER BY user_id, asset_id",
      logins,
    ),
    favorites: userAssetsOf(
      db,
      "SELECT user_id, asset_id FROM user_favorites ORDER BY user_id, sort",
      logins,
    ),
    tokens: (db.prepare("SELECT * FROM api_tokens ORDER BY id").all() as Row[]).map((row) =>
      tokenOf(row, logins),
    ),
  };
}

function userOf(row: Row): BackupUser {
  return {
    ...{ login: String(row.login), name: String(row.name), role: row.role as UserRole },
    ...{
      passwordHash: String(row.password_hash),
      passwordChange: Number(row.password_change) === 1,
    },
    created: Number(row.created),
  };
}

function userAssetsOf(db: Database, sql: string, logins: Map<number, string>): BackupUserAsset[] {
  return (db.prepare(sql).all() as Row[]).flatMap((row) => {
    const user = logins.get(Number(row.user_id));
    return user ? [{ user, asset: String(row.asset_id) }] : [];
  });
}

function tokenOf(row: Row, logins: Map<number, string>): BackupToken {
  const createdBy = row.user_id === null ? null : (logins.get(Number(row.user_id)) ?? null);
  return {
    ...{ name: String(row.name), scope: row.scope as BackupToken["scope"], hash: String(row.hash) },
    ...{ createdBy, created: Number(row.created) },
  };
}

/** Anzahl für Vorschau und Ergebnis; prüft Version 3 (Admin, eindeutige Namen und Hashes) */
export function usersCounts(backup: ConfigBackup): { users: number | null; tokens: number | null } {
  if (backup.version < USERS_BACKUP_VERSION) return { users: null, tokens: null };
  const users = backup.users ?? [];
  const tokens = backup.tokens ?? [];
  if (!users.some((user) => user.role === "admin")) {
    throw new HttpError(422, "backup-no-admin", "Backup contains no admin");
  }
  const login = firstDuplicate(users.map((user) => user.login.toLowerCase()));
  if (login !== null) throw invalid("users", { login });
  const token = firstDuplicate(tokens.map((each) => each.hash));
  // Nur der Name des Tokens, nie der Hash
  if (token !== null)
    throw invalid("tokens", { token: tokens.find((t) => t.hash === token)?.name });
  return { users: users.length, tokens: tokens.length };
}

function invalid(field: string, details: Record<string, unknown>): HttpError {
  return new HttpError(422, "backup-invalid", `Backup has duplicate ${field}`, {
    field,
    ...details,
  });
}

function firstDuplicate(values: string[]): string | null {
  const seen = new Set<string>();
  for (const value of values) {
    if (seen.has(value)) return value;
    seen.add(value);
  }
  return null;
}

/** Version 3: ersetzt Benutzer und Tokens, beendet alle Sitzungen; nach dem Haus aufrufen */
export function importUsers(db: Database, backup: ConfigBackup, sessions: SessionStore): void {
  // Über den Store, damit offene WebSockets der beendeten Sitzungen schließen
  sessions.deleteAll();
  for (const table of ["user_favorites", "user_grants", "api_tokens", "users"])
    db.prepare(`DELETE FROM ${table}`).run();
  const ids = insertUsers(db, backup.users ?? []);
  insertTokens(db, backup.tokens ?? [], ids);
  const assetsOf = (list: BackupUserAsset[] | undefined) =>
    (list ?? []).flatMap(({ user, asset }) => {
      const id = ids.get(user.toLowerCase());
      return id === undefined ? [] : [{ user: id, asset }];
    });
  restoreUserAssets(db, { grants: assetsOf(backup.grants), favorites: assetsOf(backup.favorites) });
}

/** Liefert Anmeldename (klein) → neue ID */
function insertUsers(db: Database, users: readonly BackupUser[]): Map<string, number> {
  const statement = db.prepare(
    "INSERT INTO users (login, name, role, password_hash, password_change, created) " +
      "VALUES (?, ?, ?, ?, ?, ?)",
  );
  const ids = new Map<string, number>();
  for (const user of users) {
    const login = user.login.toLowerCase();
    const values = [user.name, user.role, user.passwordHash, user.passwordChange ? 1 : 0];
    const result = statement.run(login, ...values, user.created);
    ids.set(login, Number(result.lastInsertRowid));
  }
  return ids;
}

function insertTokens(db: Database, tokens: readonly BackupToken[], ids: Map<string, number>) {
  const statement = db.prepare(
    "INSERT INTO api_tokens (user_id, hash, scope, name, created) VALUES (?, ?, ?, ?, ?)",
  );
  for (const token of tokens) {
    const createdBy =
      token.createdBy === null ? null : (ids.get(token.createdBy.toLowerCase()) ?? null);
    statement.run(createdBy, token.hash, token.scope, token.name, token.created);
  }
}

interface UserAsset {
  user: number;
  asset: string;
}

/** Freigaben und Favoriten (Favoriten in ihrer Reihenfolge) */
export interface UserAssets {
  grants: UserAsset[];
  favorites: UserAsset[];
}

/** Version 1 und 2: vor dem Löschen der Geräte lesen (das CASCADE löscht sie sonst) */
export function keepUserAssets(db: Database): UserAssets {
  const read = (sql: string) =>
    (db.prepare(sql).all() as Row[]).map((row) => ({
      user: Number(row.user_id),
      asset: String(row.asset_id),
    }));
  return {
    grants: read("SELECT user_id, asset_id FROM user_grants ORDER BY user_id, asset_id"),
    favorites: read("SELECT user_id, asset_id FROM user_favorites ORDER BY user_id, sort"),
  };
}

/** Schreibt Freigaben und Favoriten für Geräte, die es gibt; die übrigen entfallen */
export function restoreUserAssets(db: Database, kept: UserAssets): void {
  const exists =
    "EXISTS (SELECT 1 FROM assets WHERE id = ?) AND EXISTS (SELECT 1 FROM users WHERE id = ?)";
  const grant = db.prepare(
    `INSERT OR IGNORE INTO user_grants (user_id, asset_id) SELECT ?, ? WHERE ${exists}`,
  );
  for (const { user, asset } of kept.grants) grant.run(user, asset, asset, user);
  const favorite = db.prepare(
    "INSERT OR IGNORE INTO user_favorites (user_id, asset_id, sort) SELECT ?, ?, ? WHERE " + exists,
  );
  kept.favorites.forEach(({ user, asset }, index) =>
    favorite.run(user, asset, index + 1, asset, user),
  );
}
