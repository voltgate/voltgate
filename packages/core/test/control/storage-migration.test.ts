// Migrationen 012/013: Eigenschaften und Halte-Listen an den Speicher, Strategie `battery` geteilt
import { describe, expect, it } from "vitest";
import { moveStorageValues, splitBatteryStrategy } from "../../src/control/storage-migration.js";
import { openDatabase, type Database } from "../../src/db/database.js";
import { migrate } from "../../src/db/migrate.js";
import { VOLTGATE_MIGRATIONS } from "../../src/db/migrations/voltgate/index.js";

/** Datenbank mit Schema bis `version`, Addons, Speicher `speicher`/`zweiter`, Verbraucher `wallbox` */
function seeded(version: number, addonEnabled = true): Database {
  const db = openDatabase(":memory:");
  migrate(
    db,
    VOLTGATE_MIGRATIONS.filter((m) => m.version <= version),
  );
  const addon = db.prepare(
    "INSERT INTO addons (id, version, enabled, installed_at, source, tier) VALUES (?, '1.0.0', ?, 0, 'bundled', 'official')",
  );
  addon.run("simulator", 1);
  addon.run("strategy-battery", addonEnabled ? 1 : 0);
  const device = db.prepare(
    "INSERT INTO devices (id, addon, type, name, created) VALUES (?, 'simulator', 'sim', ?, 0)",
  );
  for (const id of ["akku", "akku2", "box", "plug"]) device.run(id, id);
  asset(db, "speicher", "akku", "storage", { priorityUntilSoc: 40 });
  asset(db, "zweiter", "akku2", "storage", { reserveSoc: 30 });
  asset(db, "wallbox", "box", "consumer");
  asset(db, "steckdose", "plug", "consumer");
  return db;
}

function asset(db: Database, id: string, device: string, fn: string, settings = {}) {
  db.prepare(
    "INSERT INTO assets (id, device, function, name, settings, created) VALUES (?, ?, ?, ?, ?, 0)",
  ).run(id, device, fn, id, JSON.stringify(settings));
}

function target(db: Database, strategy: string, node: string, config: object, enabled = true) {
  db.prepare(
    "INSERT INTO strategy_targets (addon, strategy, node, enabled, config) VALUES ('strategy-battery', ?, ?, ?, ?)",
  ).run(strategy, node, enabled ? 1 : 0, JSON.stringify(config));
}

const settingsOf = (db: Database, id: string): unknown =>
  JSON.parse(
    String(db.prepare("SELECT settings FROM assets WHERE id = ?").get(id)?.settings ?? "{}"),
  );

const configOf = (db: Database, strategy: string, node: string): unknown =>
  JSON.parse(
    String(
      db
        .prepare("SELECT config FROM strategy_targets WHERE strategy = ? AND node = ?")
        .get(strategy, node)?.config ?? "null",
    ),
  );

describe("moveStorageValues (Migration 012)", () => {
  it("übernimmt gespeicherte Werte über migrate; der Wirkungsgrad entfällt", () => {
    const db = seeded(11);
    target(db, "forecast", "speicher", {
      ...{ maxSoc: 80, capacity: 9.5, reserveSoc: 15, chargePower: 4000, efficiency: 90 },
    });
    const { notes } = migrate(db, VOLTGATE_MIGRATIONS);
    expect(settingsOf(db, "speicher")).toEqual({
      ...{ priorityUntilSoc: 40, capacity: 9.5, reserveSoc: 15, chargePower: 4000 },
    });
    expect(configOf(db, "forecast", "speicher")).toEqual({ maxSoc: 80 });
    expect(notes).toContainEqual({
      ...{ level: "info", msg: "storage settings moved" },
      fields: { storage: "speicher", fields: "capacity,reserveSoc,chargePower" },
    });
  });

  it("ein Wert am Speicher bleibt; ungültige Werte werden nicht übernommen", () => {
    const db = seeded(12);
    target(db, "forecast", "zweiter", { reserveSoc: 10, capacity: 9.3, chargePower: 2000 });
    moveStorageValues(db);
    expect(settingsOf(db, "zweiter")).toEqual({ reserveSoc: 30, chargePower: 2000 });
    expect(configOf(db, "forecast", "zweiter")).toEqual({});
  });

  it.each([
    { key: "capacity", valid: [0.5, 500], invalid: [0, 0.4, 0.75, 500.5] },
    { key: "reserveSoc", valid: [0, 90], invalid: [-1, 0.5, 91] },
    { key: "chargePower", valid: [100, 50_000], invalid: [0, 99, 150, 50_100] },
  ])("feste Grenzen für $key", ({ key, valid, invalid }) => {
    const moved = (value: number) => {
      const db = seeded(12);
      target(db, "forecast", "speicher", { [key]: value });
      moveStorageValues(db);
      return settingsOf(db, "speicher");
    };
    for (const value of valid) expect(moved(value)).toEqual({ priorityUntilSoc: 40, [key]: value });
    for (const value of invalid) expect(moved(value), `${value}`).toEqual({ priorityUntilSoc: 40 });
  });

  it("übernimmt auch Werte inaktiver Ziele; idempotent", () => {
    const db = seeded(12);
    target(db, "forecast", "speicher", { capacity: 5 }, false);
    target(db, "forecast", "zweiter", { capacity: 8 });
    moveStorageValues(db);
    expect(settingsOf(db, "speicher")).toMatchObject({ capacity: 5 });
    expect(settingsOf(db, "zweiter")).toMatchObject({ capacity: 8 });
    const before = [settingsOf(db, "speicher"), configOf(db, "forecast", "speicher")];
    expect(moveStorageValues(db)).toEqual([]);
    expect([settingsOf(db, "speicher"), configOf(db, "forecast", "speicher")]).toEqual(before);
  });
});

const orderOf = (db: Database): unknown =>
  JSON.parse(
    String(
      db.prepare("SELECT value FROM settings WHERE key = 'control.strategyOrder'").get()?.value ??
        "null",
    ),
  );

const setOrder = (db: Database, order: string[]) =>
  db
    .prepare("INSERT INTO settings (key, value) VALUES ('control.strategyOrder', ?)")
    .run(JSON.stringify(order));

describe("splitBatteryStrategy (Migration 013)", () => {
  it("vereinigt wirksame Listen am Speicher über migrate; IDs ohne Verbraucher entfallen", () => {
    const db = seeded(12);
    target(db, "battery", "speicher", { holdWhile: ["wallbox", "weg"], priceLimit: 10 });
    target(db, "forecast", "speicher", { exclude: ["steckdose", "wallbox"], maxSoc: 80 });
    const { notes } = migrate(db, VOLTGATE_MIGRATIONS);
    expect(settingsOf(db, "speicher")).toEqual({
      ...{ priorityUntilSoc: 40, holdWhile: ["wallbox", "steckdose"] },
    });
    expect(configOf(db, "battery", "speicher")).toEqual({ priceLimit: 10 });
    expect(configOf(db, "forecast", "speicher")).toEqual({ maxSoc: 80 });
    expect(notes).toContainEqual({
      ...{ level: "info", msg: "hold list moved" },
      fields: { storage: "speicher", consumers: "wallbox,steckdose" },
    });
  });

  it("bestehende Liste bleibt vorn; inaktives Ziel verworfen mit Note", () => {
    const db = seeded(13);
    asset(db, "dritter", "akku", "storage", { holdWhile: ["steckdose"] });
    target(db, "battery", "dritter", { holdWhile: ["wallbox"] });
    target(db, "forecast", "zweiter", { exclude: ["wallbox"] }, false);
    const notes = splitBatteryStrategy(db);
    expect(settingsOf(db, "dritter")).toEqual({ holdWhile: ["steckdose", "wallbox"] });
    expect(settingsOf(db, "zweiter")).toEqual({ reserveSoc: 30 });
    expect(configOf(db, "forecast", "zweiter")).toEqual({});
    expect(notes).toContainEqual({
      ...{ level: "warn", msg: "hold list dropped" },
      fields: { storage: "zweiter", consumers: "wallbox", strategy: "forecast", cause: "inactive" },
    });
  });

  it("bei inaktivem Addon verworfen mit Note", () => {
    const db = seeded(13, false);
    target(db, "battery", "speicher", { holdWhile: ["wallbox"] });
    const notes = splitBatteryStrategy(db);
    expect(settingsOf(db, "speicher")).toEqual({ priorityUntilSoc: 40 });
    expect(configOf(db, "battery", "speicher")).toEqual({});
    expect(notes).toEqual([
      {
        ...{ level: "warn", msg: "hold list dropped" },
        fields: {
          storage: "speicher",
          consumers: "wallbox",
          strategy: "battery",
          cause: "addon-inactive",
        },
      },
    ]);
  });

  it("Ziele auf Verbrauchern werden socSwitch, die Reihenfolge bekommt es hinter battery", () => {
    const db = seeded(13);
    const thresholds = { onAboveSoc: 80, offBelowSoc: 50 };
    target(db, "battery", "wallbox", thresholds);
    target(db, "battery", "steckdose", {}, false);
    target(db, "battery", "speicher", { priceLimit: 10 });
    setOrder(db, ["strategy-tariff/window", "strategy-battery/battery", "strategy-plan/plan"]);
    const notes = splitBatteryStrategy(db);
    expect(configOf(db, "socSwitch", "wallbox")).toEqual(thresholds);
    expect(configOf(db, "battery", "wallbox")).toBeNull();
    expect(configOf(db, "socSwitch", "steckdose")).toEqual({});
    expect(configOf(db, "battery", "speicher")).toEqual({ priceLimit: 10 });
    expect(orderOf(db)).toEqual([
      ...["strategy-tariff/window", "strategy-battery/battery", "strategy-battery/socSwitch"],
      "strategy-plan/plan",
    ]);
    expect(notes).toEqual([
      {
        ...{ level: "info", msg: "strategy targets moved" },
        fields: { from: "battery", to: "socSwitch", count: 2 },
      },
    ]);
  });

  it("ein vorhandenes socSwitch-Ziel geht vor; Reihenfolge ohne battery bleibt", () => {
    const db = seeded(13);
    target(db, "socSwitch", "wallbox", { onAboveSoc: 70 });
    target(db, "battery", "wallbox", { onAboveSoc: 95 });
    setOrder(db, ["strategy-plan/plan"]);
    const notes = splitBatteryStrategy(db);
    expect(configOf(db, "socSwitch", "wallbox")).toEqual({ onAboveSoc: 70 });
    expect(configOf(db, "battery", "wallbox")).toBeNull();
    expect(orderOf(db)).toEqual(["strategy-plan/plan"]);
    expect(notes).toContainEqual({
      ...{ level: "warn", msg: "strategy targets dropped" },
      fields: { strategy: "battery", count: 1, cause: "socSwitch-exists" },
    });
  });

  it("idempotent; ohne Reihenfolge keine neue", () => {
    const db = seeded(13);
    target(db, "battery", "speicher", { holdWhile: ["wallbox"] });
    target(db, "battery", "wallbox", { onAboveSoc: 80 });
    splitBatteryStrategy(db);
    const state = () => [
      settingsOf(db, "speicher"),
      configOf(db, "battery", "speicher"),
      configOf(db, "socSwitch", "wallbox"),
    ];
    const before = state();
    expect(splitBatteryStrategy(db)).toEqual([]);
    expect(state()).toEqual(before);
    expect(orderOf(db)).toBeNull();
  });
});
