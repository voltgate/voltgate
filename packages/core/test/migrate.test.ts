import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { openDatabase } from "../src/db/database.js";
import { currentVersion, migrate } from "../src/db/migrate.js";
import { VOLTGATE_MIGRATIONS } from "../src/db/migrations/voltgate/index.js";

describe("migrate", () => {
  it("legt die Grundtabellen an und ist wiederholbar", () => {
    const db = openDatabase(":memory:");
    expect(migrate(db, VOLTGATE_MIGRATIONS)).toEqual(VOLTGATE_MIGRATIONS.map((m) => m.version));
    expect(migrate(db, VOLTGATE_MIGRATIONS)).toEqual([]);
    const tables = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
      .all();
    expect(tables.map((t) => t.name)).toEqual(
      expect.arrayContaining([
        "addon_kv",
        "addons",
        "api_tokens",
        "auth_sessions",
        "devices",
        "schema_version",
        "settings",
        "site",
        "users",
      ]),
    );
  });

  it("wendet nur neue Migrationen in Reihenfolge an", () => {
    const db = openDatabase(":memory:");
    migrate(db, [{ version: 1, name: "001", sql: "CREATE TABLE a (x)" }]);
    const applied = migrate(db, [
      { version: 3, name: "003", sql: "ALTER TABLE a ADD COLUMN z" },
      { version: 1, name: "001", sql: "CREATE TABLE a (x)" },
      { version: 2, name: "002", sql: "ALTER TABLE a ADD COLUMN y" },
    ]);
    expect(applied).toEqual([2, 3]);
    expect(currentVersion(db)).toBe(3);
  });

  it("rollt eine fehlerhafte Migration vollständig zurück", () => {
    const db = openDatabase(":memory:");
    const broken = {
      version: 1,
      name: "001_broken",
      sql: "CREATE TABLE ok (x); CREATE TABLE ok (y);",
    };
    expect(() => migrate(db, [broken])).toThrow(/001_broken fehlgeschlagen/);
    expect(currentVersion(db)).toBe(0);
    expect(db.prepare("SELECT name FROM sqlite_master WHERE name = 'ok'").get()).toBeUndefined();
  });

  it("bricht bei einer Datenbank einer neueren Version mit klarer Meldung ab", () => {
    const db = openDatabase(":memory:");
    migrate(db, [
      { version: 1, name: "001", sql: "CREATE TABLE a (x)" },
      { version: 2, name: "002", sql: "ALTER TABLE a ADD COLUMN y" },
    ]);
    expect(() => migrate(db, [{ version: 1, name: "001", sql: "CREATE TABLE a (x)" }])).toThrow(
      "Datenbank stammt von einer neueren Version (Schema 2, bekannt bis 1)",
    );
  });

  it("öffnet Dateien mit WAL und Fremdschlüsseln", () => {
    const db = openDatabase(
      join(mkdtempSync(join(tmpdir(), "voltgate-db-")), "sub", "voltgate.db"),
    );
    expect(db.prepare("PRAGMA journal_mode").get()?.journal_mode).toBe("wal");
    expect(db.prepare("PRAGMA foreign_keys").get()?.foreign_keys).toBe(1);
    db.close();
  });
});
