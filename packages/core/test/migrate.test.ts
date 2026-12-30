import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { SiteNode, StoredNotifications } from "@voltgate/sdk/schema";
import { describe, expect, it } from "vitest";
import { AssetRepo } from "../src/assets/asset-repo.js";
import { openDatabase } from "../src/db/database.js";
import { currentVersion, migrate } from "../src/db/migrate.js";
import { VOLTGATE_MIGRATIONS } from "../src/db/migrations/voltgate/index.js";
import { HouseRepo } from "../src/house/house-repo.js";
import { NotificationRuleRepo } from "../src/notifications/rule-repo.js";

/** Versionen ab `from` bis zur neuesten Migration */
const versionsFrom = (from: number) =>
  VOLTGATE_MIGRATIONS.map((m) => m.version).filter((version) => version >= from);

describe("migrate", () => {
  it("legt die Grundtabellen an und ist wiederholbar", () => {
    const db = openDatabase(":memory:");
    expect(migrate(db, VOLTGATE_MIGRATIONS).applied).toEqual(
      VOLTGATE_MIGRATIONS.map((m) => m.version),
    );
    expect(migrate(db, VOLTGATE_MIGRATIONS)).toEqual({ applied: [], notes: [] });
    const tables = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
      .all();
    expect(tables.map((t) => t.name)).toEqual(
      expect.arrayContaining([
        "addon_kv",
        "addons",
        "api_tokens",
        "asset_notifications",
        "assets",
        "auth_sessions",
        "circuits",
        "devices",
        "floors",
        "rooms",
        "schema_version",
        "settings",
        "site",
        "user_dashboard",
        "user_favorites",
        "user_grants",
        "users",
      ]),
    );
  });

  it("Migration 014: Regeln verschwinden mit dem Gerät", () => {
    const db = openDatabase(":memory:");
    migrate(
      db,
      VOLTGATE_MIGRATIONS.filter((m) => m.version < 14),
    );
    db.exec(`
      INSERT INTO addons (id, version, installed_at, source, tier)
        VALUES ('shelly', '1.0.0', 1, 'catalog', 'official');
      INSERT INTO devices (id, addon, type, name, config, enabled, created)
        VALUES ('plug', 'shelly', 'shelly', 'Plug', '{}', 1, 42);
      INSERT INTO assets (id, device, function, name, switchable, settings, sort, created)
        VALUES ('washer', 'plug', 'consumer', 'Waschmaschine', 1, '{}', 1, 42);
    `);
    expect(migrate(db, VOLTGATE_MIGRATIONS).applied).toEqual(versionsFrom(14));
    const rules = new NotificationRuleRepo(db);
    expect(rules.all()).toEqual([]);
    const entry = { asset: "washer", rules: { finished: "once" }, threshold: 5, delay: null };
    rules.save(entry as StoredNotifications);
    expect(rules.find("washer")).toEqual(entry);
    new AssetRepo(db).delete("washer");
    expect(rules.all()).toEqual([]);
  });

  it("Migration 009: bestehende Verbindungen behalten alles, provides und model sind NULL", () => {
    const db = openDatabase(":memory:");
    const before = VOLTGATE_MIGRATIONS.filter((m) => m.version < 9);
    migrate(db, before);
    db.prepare(
      "INSERT INTO addons (id, version, installed_at, source, tier) VALUES (?, ?, ?, ?, ?)",
    ).run("shelly", "1.0.0", 1, "catalog", "official");
    db.prepare(
      `INSERT INTO devices (id, addon, type, name, config, enabled, created)
       VALUES ('plug', 'shelly', 'shelly', 'Plug', '{"host":"1.2.3.4"}', 1, 42)`,
    ).run();
    expect(migrate(db, VOLTGATE_MIGRATIONS).applied).toEqual(versionsFrom(9));
    expect(db.prepare("SELECT * FROM devices").all()).toEqual([
      {
        ...{ id: "plug", addon: "shelly", type: "shelly", name: "Plug" },
        ...{ config: '{"host":"1.2.3.4"}', enabled: 1, created: 42, provides: null, model: null },
        ...{ identity: null, identity_confirmed: 0 },
      },
    ]);
  });

  it("Migration 011: bestehende Verbindungen behalten alles und haben noch keine Kennung", () => {
    const db = openDatabase(":memory:");
    migrate(
      db,
      VOLTGATE_MIGRATIONS.filter((m) => m.version <= 10),
    );
    db.prepare(
      "INSERT INTO addons (id, version, installed_at, source, tier) VALUES (?, ?, ?, ?, ?)",
    ).run("shelly", "1.0.0", 1, "catalog", "official");
    db.prepare(
      `INSERT INTO devices (id, addon, type, name, config, enabled, created, provides, model)
       VALUES ('plug', 'shelly', 'shelly', 'Plug', '{"host":"1.2.3.4"}', 1, 42, '["switch@1"]', 'S')`,
    ).run();
    expect(migrate(db, VOLTGATE_MIGRATIONS).applied).toEqual(versionsFrom(11));
    expect(db.prepare("SELECT * FROM devices").all()).toEqual([
      {
        ...{ id: "plug", addon: "shelly", type: "shelly", name: "Plug" },
        ...{ config: '{"host":"1.2.3.4"}', enabled: 1, created: 42 },
        ...{ provides: '["switch@1"]', model: "S", identity: null, identity_confirmed: 0 },
      },
    ]);
  });

  it("wendet nur neue Migrationen in Reihenfolge an", () => {
    const db = openDatabase(":memory:");
    migrate(db, [{ version: 1, name: "001", sql: "CREATE TABLE a (x)" }]);
    const applied = migrate(db, [
      { version: 3, name: "003", sql: "ALTER TABLE a ADD COLUMN z" },
      { version: 1, name: "001", sql: "CREATE TABLE a (x)" },
      { version: 2, name: "002", sql: "ALTER TABLE a ADD COLUMN y" },
    ]);
    expect(applied.applied).toEqual([2, 3]);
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

  it("rollt SQL und Schema zurück, wenn `up` fehlschlägt", () => {
    const db = openDatabase(":memory:");
    const broken = {
      ...{ version: 1, name: "001_up", sql: "CREATE TABLE ok (x)" },
      up: () => {
        throw new Error("kaputt");
      },
    };
    expect(() => migrate(db, [broken])).toThrow(/001_up fehlgeschlagen: kaputt/);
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

  describe("007: Anlagenbaum → Haus und Geräte", () => {
    /** Datenbank auf Schema 6 mit Verbindungen, altem Baum und Einträgen der Regelung */
    function schema6(nodes: SiteNode[], devices: string[]) {
      const db = openDatabase(":memory:");
      migrate(
        db,
        VOLTGATE_MIGRATIONS.filter((m) => m.version <= 6),
      );
      db.prepare(
        "INSERT INTO addons (id, version, installed_at, source, tier) VALUES (?, ?, ?, ?, ?)",
      ).run("simulator", "1.0.0", 1, "bundled", "official");
      for (const id of devices)
        db.prepare(
          "INSERT INTO devices (id, addon, type, name, created) VALUES (?, 'simulator', 't', ?, 42)",
        ).run(id, id);
      const site = "INSERT INTO site (id, version, nodes, updated) VALUES (1, 3, ?, 1)";
      db.prepare(site).run(JSON.stringify(nodes));
      return db;
    }

    const node = (
      ...[id, type, parent, device, capability]: [
        string,
        SiteNode["type"],
        string | null,
        string?,
        string?,
      ]
    ): SiteNode => ({
      ...{ id, type, name: id, parent, settings: {} },
      ...(device ? { device, capability: capability ?? "meter.power@1" } : {}),
    });

    const setting = (db: ReturnType<typeof openDatabase>, key: string) => {
      const row = db.prepare("SELECT value FROM settings WHERE key = ?").get(key);
      return row ? (JSON.parse(String(row.value)) as unknown) : undefined;
    };

    it("wandelt den Baum um, behält Grenzen und meldet verworfene Knoten", () => {
      const nodes = [
        { ...node("netz", "grid", null, "netz"), settings: { maxCurrent: 35 } },
        { ...node("garage", "circuit", "netz"), settings: { maxPower: 11000 } },
        node("wallbox", "consumer", "garage", "wallbox", "charger@1"),
        node("pumpe", "consumer", "netz", "weg"),
        node("speicher", "storage", "netz", "speicher", "battery@1"),
      ];
      const db = schema6(nodes, ["netz", "wallbox", "speicher"]);
      const settings = "INSERT INTO settings (key, value) VALUES (?, ?)";
      db.prepare(settings).run("control.consumers", JSON.stringify({ pumpe: { mode: "off" } }));
      db.prepare(settings).run("control.order", JSON.stringify(["wallbox", "pumpe"]));
      db.prepare(
        "INSERT INTO strategy_targets (addon, strategy, node) VALUES ('x', 's', 'pumpe')",
      ).run();

      const { applied, notes } = migrate(db, VOLTGATE_MIGRATIONS);
      expect(applied).toContain(7);
      expect(notes).toEqual([
        { level: "info", msg: "site converted", fields: { assets: 3, circuits: 1, dropped: 1 } },
        {
          level: "warn",
          msg: "site node dropped",
          fields: { node: "pumpe", type: "consumer", reason: "unknown-device" },
        },
      ]);
      const assets = new AssetRepo(db).list();
      expect(assets.map((a) => [a.id, a.function, a.circuit, a.switchable, a.created])).toEqual([
        ["netz", "grid", null, false, 42],
        ["wallbox", "consumer", "garage", true, 42],
        ["speicher", "storage", null, true, 42],
      ]);
      const house = new HouseRepo(db);
      expect(house.floors()).toEqual([{ id: "eg", level: 0, name: null }]);
      expect(house.circuits()).toMatchObject([{ id: "garage", maxPower: 11000, meter: null }]);
      expect(house.grid()).toEqual({ maxCurrent: 35 });
      // Einträge des verworfenen Knotens sind bereinigt
      expect(setting(db, "control.order")).toEqual(["wallbox"]);
      expect(setting(db, "control.consumers")).toEqual({});
      expect(db.prepare("SELECT * FROM strategy_targets").all()).toEqual([]);
      // Die Tabelle `site` bleibt für einen Rückweg auf 0.6 unverändert
      expect(db.prepare("SELECT version FROM site").get()?.version).toBe(3);
    });

    it("ohne Baum: nur das Erdgeschoss", () => {
      const db = openDatabase(":memory:");
      expect(migrate(db, VOLTGATE_MIGRATIONS).notes).toEqual([
        { level: "info", msg: "site converted", fields: { assets: 0, circuits: 0, dropped: 0 } },
      ]);
      expect(new HouseRepo(db).floors()).toEqual([{ id: "eg", level: 0, name: null }]);
      expect(new AssetRepo(db).list()).toEqual([]);
    });
  });

  it("Migration 010: gemeinsame Kartenreihenfolge wird Startwert jedes Benutzers, „Heute“ vorn", () => {
    const db = openDatabase(":memory:");
    migrate(
      db,
      VOLTGATE_MIGRATIONS.filter((m) => m.version < 10),
    );
    const insertUser = db.prepare(
      "INSERT INTO users (id, password_hash, created, login, name, role) VALUES (?, '-', 1, ?, ?, ?)",
    );
    insertUser.run(1, "admin", "Admin", "admin");
    insertUser.run(2, "jonas", "Jonas", "user");
    db.prepare("INSERT INTO settings (key, value) VALUES ('dashboard.order', ?)").run(
      JSON.stringify(["tibber/tibber-card", "forecast-solar/forecast-card"]),
    );
    expect(migrate(db, VOLTGATE_MIGRATIONS).applied).toEqual(versionsFrom(10));
    const rows = db.prepare("SELECT user_id, layout FROM user_dashboard ORDER BY user_id").all();
    const cards = ["lead", "tibber/tibber-card", "forecast-solar/forecast-card"];
    expect(rows.map((row) => [row.user_id, JSON.parse(String(row.layout))])).toEqual([
      [1, { cards }],
      [2, { cards }],
    ]);
    expect(db.prepare("SELECT * FROM settings WHERE key = 'dashboard.order'").all()).toEqual([]);
  });

  it("Migration 010: ohne gespeicherte Reihenfolge keine Anordnung", () => {
    const db = openDatabase(":memory:");
    migrate(
      db,
      VOLTGATE_MIGRATIONS.filter((m) => m.version < 10),
    );
    db.prepare(
      "INSERT INTO users (id, password_hash, created, login, name, role) VALUES (1, '-', 1, 'admin', 'Admin', 'admin')",
    ).run();
    db.prepare("INSERT INTO settings (key, value) VALUES ('dashboard.order', '[]')").run();
    migrate(db, VOLTGATE_MIGRATIONS);
    expect(db.prepare("SELECT * FROM user_dashboard").all()).toEqual([]);
  });

  describe("008: Benutzer", () => {
    function schema7() {
      const db = openDatabase(":memory:");
      migrate(
        db,
        VOLTGATE_MIGRATIONS.filter((m) => m.version <= 7),
      );
      db.prepare("INSERT INTO users (id, password_hash, created) VALUES (1, 'scrypt$x', 5)").run();
      db.prepare(
        "INSERT INTO auth_sessions (id, user_id, created, expires) VALUES ('s1', 1, 5, 99)",
      ).run();
      db.prepare(
        "INSERT INTO api_tokens (id, user_id, hash, scope, name, created, last_used) " +
          "VALUES (3, 1, 'h3', 'control', 'Home Assistant', 6, 7)",
      ).run();
      return db;
    }

    it("macht User 1 zum Admin „Admin“ (`admin`), behält Sitzung und Token", () => {
      const db = schema7();
      expect(migrate(db, VOLTGATE_MIGRATIONS).applied).toEqual(versionsFrom(8));
      expect(db.prepare("SELECT * FROM users").all()).toEqual([
        {
          ...{ id: 1, password_hash: "scrypt$x", created: 5, login: "admin", name: "Admin" },
          ...{ role: "admin", password_change: 0, last_login: null },
        },
      ]);
      expect(db.prepare("SELECT id, user_id, device FROM auth_sessions").all()).toEqual([
        { id: "s1", user_id: 1, device: null },
      ]);
      expect(db.prepare("SELECT * FROM api_tokens").all()).toEqual([
        {
          ...{ id: 3, user_id: 1, hash: "h3", scope: "control", name: "Home Assistant" },
          ...{ created: 6, last_used: 7 },
        },
      ]);
    });

    it("Löschen von User 1 setzt `user_id` der Tokens auf NULL und entfernt Sitzungen", () => {
      const db = schema7();
      migrate(db, VOLTGATE_MIGRATIONS);
      db.prepare("DELETE FROM users WHERE id = 1").run();
      expect(db.prepare("SELECT id, user_id FROM api_tokens").all()).toEqual([
        { id: 3, user_id: null },
      ]);
      expect(db.prepare("SELECT COUNT(*) AS n FROM auth_sessions").get()?.n).toBe(0);
    });

    it("Anmeldenamen sind eindeutig", () => {
      const db = schema7();
      migrate(db, VOLTGATE_MIGRATIONS);
      const insert =
        "INSERT INTO users (password_hash, created, login, name) VALUES ('x', 1, ?, ?)";
      expect(() => db.prepare(insert).run("admin", "Zweiter")).toThrow(/UNIQUE/);
    });
  });
});
