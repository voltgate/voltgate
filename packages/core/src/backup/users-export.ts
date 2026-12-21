// Benutzer, Freigaben, Favoriten, Anordnungen der Übersicht und API-Tokens im Backup (ab Version 3). Die Datei enthält damit
// die Hashes von Passwörtern und Tokens, nie Sitzungen. Der Import ersetzt Benutzer und Tokens und
// beendet alle Sitzungen; Freigaben und Favoriten auf unbekannte Geräte oder Benutzer entfallen.
// Version 1 und 2 lassen Benutzer und Tokens unverändert und behalten Freigaben und Favoriten für
// Geräte, die es nach dem Import noch gibt.
import { HttpError } from "@voltgate/sdk/internal";
import type {
  BackupDashboard,
  BackupToken,
  BackupUser,
  BackupUserAsset,
  ConfigBackup,
} from "@voltgate/sdk/schema";
import { layoutOf, type DashboardStore } from "../auth/dashboards.js";
import type { FavoriteStore } from "../auth/favorites.js";
import type { GrantStore, UserAsset } from "../auth/grants.js";
import type { SessionStore } from "../auth/sessions.js";
import type { StoredToken, TokenStore } from "../auth/tokens.js";
import { normalizeLogin, type UserRow, type UserStore } from "../auth/users.js";

/** Erste Version mit Benutzern und Tokens */
export const USERS_BACKUP_VERSION = 3;

export type UsersBackup = Required<
  Pick<ConfigBackup, "users" | "grants" | "favorites" | "tokens" | "dashboards">
>;

/** Benutzer, Tokens, Freigaben, Favoriten und Sitzungen in voltgate.db */
export interface UserRepos {
  users: UserStore;
  tokens: TokenStore;
  grants: GrantStore;
  favorites: FavoriteStore;
  dashboards: DashboardStore;
  sessions: SessionStore;
}

/** Freigaben und Favoriten (Favoriten in ihrer Reihenfolge) */
export interface UserAssets {
  grants: UserAsset[];
  favorites: UserAsset[];
}

export function exportUsers(repos: UserRepos): UsersBackup {
  const rows = repos.users.list();
  const logins = new Map(rows.map((user) => [user.id, user.login]));
  const named = (list: UserAsset[]): BackupUserAsset[] =>
    list.flatMap(({ user, asset }) => {
      const login = logins.get(user);
      return login ? [{ user: login, asset }] : [];
    });
  return {
    users: rows.map(userOf),
    grants: named(repos.grants.all()),
    favorites: named(repos.favorites.all()),
    tokens: repos.tokens.stored().map((token) => tokenOf(token, logins)),
    dashboards: repos.dashboards.all().flatMap(({ user, layout }): BackupDashboard[] => {
      const login = logins.get(user);
      return login ? [{ user: login, layout }] : [];
    }),
  };
}

function userOf(user: UserRow): BackupUser {
  const { login, name, role, passwordHash, passwordChange, created } = user;
  return { login, name, role, passwordHash, passwordChange, created };
}

function tokenOf(token: StoredToken, logins: Map<number, string>): BackupToken {
  const createdBy = token.userId === null ? null : (logins.get(token.userId) ?? null);
  const { name, scope, hash, created } = token;
  return { name, scope, hash, createdBy, created };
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
export function importUsers(repos: UserRepos, backup: ConfigBackup): void {
  clearUsers(repos);
  const ids = new Map(
    (backup.users ?? []).map((user) => [normalizeLogin(user.login), repos.users.restore(user)]),
  );
  const idOf = (login: string) => ids.get(normalizeLogin(login));
  restoreTokens(repos, backup, idOf);
  const assetsOf = (list: BackupUserAsset[] | undefined) =>
    (list ?? []).flatMap(({ user, asset }) => {
      const id = idOf(user);
      return id === undefined ? [] : [{ user: id, asset }];
    });
  restoreUserAssets(repos, {
    grants: assetsOf(backup.grants),
    favorites: assetsOf(backup.favorites),
  });
  restoreDashboards(repos, backup, idOf);
}

type IdOf = (login: string) => number | undefined;

/** Tokens mit ihrem Urheber, sofern es ihn gibt */
function restoreTokens(repos: UserRepos, backup: ConfigBackup, idOf: IdOf): void {
  for (const token of backup.tokens ?? []) {
    const userId = token.createdBy === null ? null : (idOf(token.createdBy) ?? null);
    repos.tokens.restore({ ...token, userId });
  }
}

/** Anordnungen der Übersicht für Benutzer, die es gibt */
function restoreDashboards(repos: UserRepos, backup: ConfigBackup, idOf: IdOf): void {
  for (const { user, layout } of backup.dashboards ?? []) {
    const id = idOf(user);
    if (id !== undefined) repos.dashboards.set(id, layoutOf(layout));
  }
}

/** Sitzungen, Favoriten, Freigaben, Tokens und Benutzer löschen */
function clearUsers(repos: UserRepos): void {
  // Über den Store, damit offene WebSockets der beendeten Sitzungen schließen
  repos.sessions.deleteAll();
  repos.favorites.deleteAll();
  repos.dashboards.deleteAll();
  repos.grants.deleteAll();
  repos.tokens.deleteAll();
  repos.users.deleteAll();
}

/** Version 1 und 2: vor dem Löschen der Geräte lesen (das CASCADE löscht sie sonst) */
export function keepUserAssets(repos: UserRepos): UserAssets {
  return { grants: repos.grants.all(), favorites: repos.favorites.all() };
}

/** Schreibt Freigaben und Favoriten für Geräte, die es gibt; die übrigen entfallen */
export function restoreUserAssets(repos: UserRepos, kept: UserAssets): void {
  repos.grants.restore(kept.grants);
  repos.favorites.restore(kept.favorites);
}
