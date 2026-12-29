// Migration 007 allein, bis zu ihrem eigenen Schema: die Zeilen stehen hier als SQL-Ergebnis fest und
// werden ohne Repositories gelesen, denn die ändern sich mit späteren Versionen (→ ADR-019)
import type { SiteNode } from "@voltgate/sdk/schema";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AssetRepo } from "../../src/assets/asset-repo.js";
import { ControlStore } from "../../src/control/control-store.js";
import { openDatabase, type Database } from "../../src/db/database.js";
import { migrate } from "../../src/db/migrate.js";
import { VOLTGATE_MIGRATIONS } from "../../src/db/migrations/voltgate/index.js";
import { HouseRepo } from "../../src/house/house-repo.js";

const upTo = (version: number) => VOLTGATE_MIGRATIONS.filter((m) => m.version <= version);

type NodeInput = Pick<SiteNode, "id" | "type" | "parent"> & Partial<SiteNode>;

const node = (input: NodeInput): SiteNode => ({
  ...{ name: input.id.toUpperCase(), settings: {} },
  ...input,
});

/** Zeiten je Verbraucher wie vom Core gespeichert */
const times = (since: number) => ({ on: true, since, lastOff: null, lastPhaseSwitch: null });

const NODES: SiteNode[] = [
  node({ id: "netz", type: "grid", parent: null, device: "netz", settings: { maxCurrent: 35 } }),
  node({
    ...{ id: "garage", type: "circuit", parent: "netz", device: "uv" },
    settings: { maxCurrent: 16, maxPower: 11000 },
  }),
  // Messpunkt mit Kindern: wird Kreis samt eigenem Zähler
  node({ id: "werkstatt", type: "measurement", parent: "garage", device: "zaehler" }),
  node({
    ...{ id: "wallbox", type: "consumer", parent: "garage", device: "box" },
    capability: "charger@1",
  }),
  node({ id: "saege", type: "consumer", parent: "werkstatt", device: "plug" }),
  node({
    ...{ id: "speicher", type: "storage", parent: "netz", device: "akku" },
    ...{ capability: "battery@1", settings: { priorityUntilSoc: 40 } },
  }),
  node({ id: "pumpe", type: "consumer", parent: "netz", device: "weg", capability: "switch@1" }),
];

const DEVICES = ["netz", "uv", "zaehler", "box", "plug", "akku"];

const SETTINGS: Record<string, unknown> = {
  "control.consumers": { pumpe: { mode: "off" }, wallbox: { mode: "on" } },
  "control.manualReverts": { pumpe: 11, wallbox: 12 },
  "control.consumerTimes": { pumpe: times(1), wallbox: times(2) },
  "control.order": ["pumpe", "wallbox"],
  "control.settings": { reserve: 100 },
};

/** Datenbank auf Schema 6 mit Verbindungen (`created` = 100, 101 …) */
function schema6(devices: readonly string[]): Database {
  const db = openDatabase(":memory:");
  migrate(db, upTo(6));
  db.prepare(
    "INSERT INTO addons (id, version, installed_at, source, tier) VALUES ('sim', '1.0.0', 1, 'bundled', 'official')",
  ).run();
  const insert = db.prepare(
    "INSERT INTO devices (id, addon, type, name, created) VALUES (?, 'sim', 't', ?, ?)",
  );
  devices.forEach((id, index) => insert.run(id, id, 100 + index));
  return db;
}

/** Anlage mit einem Knoten ohne Verbindung (`pumpe`), der überall Einträge hat */
function plant(): Database {
  const db = schema6(DEVICES);
  db.prepare("INSERT INTO site (id, version, nodes, updated) VALUES (1, 3, ?, 1)").run(
    JSON.stringify(NODES),
  );
  const setting = db.prepare("INSERT INTO settings (key, value) VALUES (?, ?)");
  for (const [key, value] of Object.entries(SETTINGS)) setting.run(key, JSON.stringify(value));
  const target = db.prepare(
    "INSERT INTO strategy_targets (addon, strategy, node, enabled, config) VALUES ('a', 's', ?, 1, '{\"x\":1}')",
  );
  for (const id of ["pumpe", "wallbox"]) target.run(id);
  return db;
}

const rows = (db: Database, table: string, order: string) =>
  db.prepare(`SELECT * FROM ${table} ORDER BY ${order}`).all();

const settingsOf = (db: Database) =>
  Object.fromEntries(
    rows(db, "settings", "key").map((r) => [String(r.key), JSON.parse(String(r.value)) as unknown]),
  );

const ASSET = { icon: null, room: null, circuit: null, switchable: 0, settings: "{}" };

function expectConverted(db: Database): void {
  expect(rows(db, "floors", "id")).toEqual([{ id: "eg", level: 0, name: null }]);
  expect(rows(db, "rooms", "id")).toEqual([]);
  expect(rows(db, "circuits", "sort")).toEqual([
    {
      ...{ id: "garage", name: "GARAGE", parent: null, max_current: 16, max_power: 11000 },
      ...{ meter: "garage-meter", sort: 1 },
    },
    {
      ...{ id: "werkstatt", name: "WERKSTATT", parent: "garage", max_current: null },
      ...{ max_power: null, meter: "werkstatt-meter", sort: 2 },
    },
  ]);
  expect(rows(db, "assets", "sort")).toEqual([
    { ...ASSET, id: "netz", device: "netz", function: "grid", name: "NETZ", sort: 0, created: 100 },
    {
      ...{ ...ASSET, id: "garage-meter", device: "uv", function: "measurement" },
      ...{ name: "GARAGE", sort: 1, created: 101 },
    },
    {
      ...{ ...ASSET, id: "werkstatt-meter", device: "zaehler", function: "measurement" },
      ...{ name: "WERKSTATT", sort: 2, created: 102 },
    },
    {
      ...{ ...ASSET, id: "wallbox", device: "box", function: "consumer", name: "WALLBOX" },
      ...{ circuit: "garage", switchable: 1, sort: 3, created: 103 },
    },
    {
      ...{ ...ASSET, id: "saege", device: "plug", function: "consumer", name: "SAEGE" },
      ...{ circuit: "werkstatt", sort: 4, created: 104 },
    },
    {
      ...{ ...ASSET, id: "speicher", device: "akku", function: "storage", name: "SPEICHER" },
      ...{ switchable: 1, settings: '{"priorityUntilSoc":40}', sort: 5, created: 105 },
    },
  ]);
}

describe("Migration 007", () => {
  afterEach(() => vi.restoreAllMocks());

  it("schreibt Etage, Kreise mit Zähler, Geräte und Netzgrenzen und meldet Verworfenes", () => {
    const db = plant();
    const { applied, notes } = migrate(db, upTo(7));
    expect(applied).toEqual([7]);
    expect(notes).toEqual([
      { level: "info", msg: "site converted", fields: { assets: 6, circuits: 2, dropped: 1 } },
      {
        ...{ level: "warn", msg: "site node dropped" },
        fields: { node: "pumpe", type: "consumer", reason: "unknown-device" },
      },
    ]);
    expectConverted(db);
  });

  it("entfernt verworfene Knoten aus Regelung und Strategien, alles Übrige bleibt", () => {
    const db = plant();
    migrate(db, upTo(7));
    expect(settingsOf(db)).toEqual({
      "control.consumers": { wallbox: { mode: "on" } },
      "control.manualReverts": { wallbox: 12 },
      "control.consumerTimes": { wallbox: times(2) },
      "control.order": ["wallbox"],
      "control.settings": { reserve: 100 },
      "house.grid": { maxCurrent: 35 },
    });
    expect(rows(db, "strategy_targets", "node")).toEqual([
      { addon: "a", strategy: "s", node: "wallbox", enabled: 1, config: '{"x":1}' },
    ]);
  });

  it("ohne Baum: nur das Erdgeschoss, keine Netzgrenzen", () => {
    const db = schema6([]);
    expect(migrate(db, upTo(7)).notes).toEqual([
      { level: "info", msg: "site converted", fields: { assets: 0, circuits: 0, dropped: 0 } },
    ]);
    expect(rows(db, "floors", "id")).toEqual([{ id: "eg", level: 0, name: null }]);
    expect(rows(db, "circuits", "id")).toEqual([]);
    expect(rows(db, "assets", "id")).toEqual([]);
    expect(settingsOf(db)).toEqual({});
  });

  it("hängt nicht an den Repositories des laufenden Codes", () => {
    const changed = () => {
      throw new Error("Repository der laufenden Version");
    };
    vi.spyOn(AssetRepo.prototype, "insert").mockImplementation(changed);
    vi.spyOn(HouseRepo.prototype, "insertCircuit").mockImplementation(changed);
    vi.spyOn(ControlStore.prototype, "forget").mockImplementation(changed);
    const db = plant();
    migrate(db, upTo(7));
    expectConverted(db);
  });
});
