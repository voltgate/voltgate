// Benutzer im Backup: Verweise auf unbekannte Benutzer entfallen, doppelte Namen werden abgelehnt
import type { BackupUser, ConfigBackup } from "@voltgate/sdk/schema";
import { FakeClock } from "@voltgate/sdk/testing";
import { beforeEach, describe, expect, it } from "vitest";
import { DashboardStore, emptyLayout } from "../../src/auth/dashboards.js";
import { FavoriteStore } from "../../src/auth/favorites.js";
import { GrantStore } from "../../src/auth/grants.js";
import { SessionStore } from "../../src/auth/sessions.js";
import { TokenStore } from "../../src/auth/tokens.js";
import { UserStore } from "../../src/auth/users.js";
import {
  exportUsers,
  importUsers,
  type UserRepos,
  usersCounts,
} from "../../src/backup/users-export.js";
import { openDatabase } from "../../src/db/database.js";
import { migrate } from "../../src/db/migrate.js";
import { VOLTGATE_MIGRATIONS } from "../../src/db/migrations/voltgate/index.js";
import { silentLogger } from "../../src/logger.js";

const user = (login: string, role: "admin" | "user" = "user"): BackupUser => ({
  ...{ login, name: login, role, passwordHash: "-", passwordChange: false, created: 1 },
});
const token = (name: string, createdBy: string | null, hash = name) => ({
  ...{ name, scope: "read" as const, hash, createdBy, created: 1 },
});
const backup = (fields: Partial<ConfigBackup> = {}): ConfigBackup => ({
  ...{ format: "voltgate-config", version: 3, created: 1, coreVersion: "1.0.0" },
  ...{ addons: [], devices: [], settings: {}, users: [user("ada", "admin")] },
  ...fields,
});

let repos: UserRepos;

/** Leere Datenbank mit dem Gerät `plug` */
beforeEach(() => {
  const db = openDatabase(":memory:");
  migrate(db, VOLTGATE_MIGRATIONS);
  db.exec("PRAGMA foreign_keys = OFF");
  db.exec(
    "INSERT INTO assets (id, device, function, name, created) VALUES ('plug', 'd', 'consumer', 'Plug', 1)",
  );
  db.exec("PRAGMA foreign_keys = ON");
  const clock = new FakeClock();
  repos = {
    ...{ users: new UserStore(db, clock), tokens: new TokenStore(db, clock, silentLogger()) },
    ...{ grants: new GrantStore(db), favorites: new FavoriteStore(db) },
    ...{
      dashboards: new DashboardStore(db),
      sessions: new SessionStore(db, clock, silentLogger()),
    },
  };
});

describe("importUsers", () => {
  it("lässt Verweise auf unbekannte Benutzer weg und behält Tokens ohne Urheber", () => {
    const own = (login: string) => ({ user: login, asset: "plug" });
    const layout = { kpis: ["pv"] };
    importUsers(
      repos,
      backup({
        // Groß- und Kleinschreibung der Verweise spielt keine Rolle
        users: [user("Ada", "admin")],
        ...{ grants: [own("ADA"), own("weg")], favorites: [own("weg"), own("ada")] },
        dashboards: [
          { user: "weg", layout },
          { user: "ada", layout },
        ],
        tokens: [token("a", "ada"), token("b", null), token("c", "weg")],
      }),
    );
    const id = repos.users.byLogin("ada")?.id;
    expect(repos.grants.all()).toEqual([{ user: id, asset: "plug" }]);
    expect(repos.favorites.all()).toEqual([{ user: id, asset: "plug" }]);
    expect(repos.dashboards.all()).toEqual([{ user: id, layout: { ...emptyLayout(), ...layout } }]);
    expect(repos.tokens.stored().map((each) => [each.name, each.userId])).toEqual([
      ["a", id],
      ["b", null],
      ["c", null],
    ]);
  });

  it("ersetzt vorhandene Benutzer auch ohne die optionalen Felder", () => {
    importUsers(repos, backup({ tokens: [token("a", null)], users: [user("alt", "admin")] }));
    const cookie = repos.sessions.create(repos.users.byLogin("alt")!.id);
    expect(repos.sessions.validate(cookie)).not.toBeNull();
    importUsers(repos, backup());
    expect(repos.users.list().map((each) => each.login)).toEqual(["ada"]);
    expect(repos.tokens.stored()).toEqual([]);
    expect(repos.sessions.validate(cookie)).toBeNull();
    importUsers(repos, backup({ users: undefined }));
    expect(repos.users.list()).toEqual([]);
  });
});

describe("exportUsers", () => {
  it("nennt Benutzer beim Anmeldenamen; Einträge ohne Benutzer entfallen", () => {
    importUsers(repos, backup({ tokens: [token("a", "ada"), token("b", null)] }));
    const id = repos.users.byLogin("ada")!.id;
    const assets = [
      { user: id, asset: "plug" },
      { user: 99, asset: "plug" },
    ];
    const orphan = { userId: 99, hash: "c", scope: "read" as const, name: "c", created: 1 };
    const stored = [...repos.tokens.stored(), orphan];
    // Mit Fremdschlüsseln kommen solche Zeilen nicht aus der Datenbank
    const stale = {
      ...repos,
      ...{ grants: { all: () => assets }, favorites: { all: () => assets } },
      dashboards: { all: () => assets.map((each) => ({ ...each, layout: emptyLayout() })) },
      tokens: { stored: () => stored },
    } as unknown as UserRepos;
    const exported = exportUsers(stale);
    expect(exported.users).toEqual([user("ada", "admin")]);
    expect(exported.grants).toEqual([{ user: "ada", asset: "plug" }]);
    expect(exported.favorites).toEqual([{ user: "ada", asset: "plug" }]);
    expect(exported.dashboards).toEqual([{ user: "ada", layout: emptyLayout() }]);
    expect(exported.tokens.map((each) => each.createdBy)).toEqual(["ada", null, null]);
  });
});

describe("usersCounts", () => {
  it.each([1, 2])("zählt in Version %i nichts", (version) => {
    expect(usersCounts(backup({ version }))).toEqual({ users: null, tokens: null });
  });

  it("zählt ab Version 3 und verlangt einen Admin", () => {
    const tokens = [token("a", null)];
    expect(usersCounts(backup({ tokens }))).toEqual({ users: 1, tokens: 1 });
    expect(usersCounts(backup())).toEqual({ users: 1, tokens: 0 });
    for (const users of [undefined, [user("ada")]])
      expect(() => usersCounts(backup({ users }))).toThrow(
        expect.objectContaining({ status: 422, code: "backup-no-admin" }),
      );
  });

  it("lehnt doppelte Anmeldenamen ohne Rücksicht auf Groß- und Kleinschreibung ab", () => {
    const users = [user("ada", "admin"), user("ADA")];
    expect(() => usersCounts(backup({ users }))).toThrow(
      expect.objectContaining({
        code: "backup-invalid",
        details: { field: "users", login: "ada" },
      }),
    );
  });

  it("nennt bei doppelten Tokens nur den Namen, nie den Hash", () => {
    const tokens = [token("a", null, "geheimer-hash"), token("b", null, "geheimer-hash")];
    try {
      usersCounts(backup({ tokens }));
      expect.unreachable();
    } catch (err) {
      expect(err).toMatchObject({ code: "backup-invalid", details: { token: "a" } });
      expect(JSON.stringify(err) + String(err)).not.toContain("geheimer-hash");
    }
  });
});
