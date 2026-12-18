import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { SiteNode } from "@voltgate/sdk/schema";
import { describe, expect, it } from "vitest";
import { AssetRepo } from "../src/assets/asset-repo.js";
import { openDatabase } from "../src/db/database.js";
import { currentVersion, migrate } from "../src/db/migrate.js";
import { VOLTGATE_MIGRATIONS } from "../src/db/migrations/voltgate/index.js";
import { HouseRepo } from "../src/house/house-repo.js";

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
        "assets",
        "auth_sessions",
        "circuits",
        "devices",
        "floors",
        "rooms",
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
});
