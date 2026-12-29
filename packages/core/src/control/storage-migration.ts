// Umwandlung gespeicherter Daten für die neuen Eigenschaften am Speicher (Migrationen 012/013 und
// Import älterer Backups, gleiche Funktionen). Beide sind idempotent und arbeiten direkt auf den
// Tabellen `assets` und `strategy_targets`, damit sie zu jedem Schema ab 011 passen.
import { isRecord, valueError } from "@voltgate/sdk/internal";
import type { SettingField } from "@voltgate/sdk/schema";
import type { Database } from "../db/database.js";
import type { MigrationNote } from "../db/migrate.js";

const ADDON = "strategy-battery";
/**
 * Werte, die aus `forecast` an den Speicher wandern, mit den Grenzen zur Zeit der Migration 012;
 * bewusst nicht aus `STORAGE_SETTINGS_SCHEMA`, das sich ändern kann (→ ADR-019)
 */
const MOVED: readonly SettingField[] = [
  { type: "number", key: "capacity", label: "", min: 0.5, max: 500, step: 0.5 },
  { type: "number", key: "reserveSoc", label: "", min: 0, max: 90, step: 1 },
  { type: "number", key: "chargePower", label: "", min: 100, max: 50_000, step: 100 },
];
/** Fallen aus den Configs von `forecast` (der Wirkungsgrad entfällt ganz) */
const DROPPED = [...MOVED.map((field) => field.key), "efficiency"];

interface TargetRow {
  strategy: string;
  node: string;
  enabled: boolean;
  config: Record<string, unknown>;
}

interface StorageRow {
  id: string;
  settings: Record<string, unknown>;
}

/**
 * Migration 012: Kapazität, Reserve und Ladeleistung ausdrücklich gespeicherter Ziele von `forecast`
 * gehen an den Speicher, wenn dort noch nichts steht (aktive Ziele zuerst); danach fallen sie samt
 * Wirkungsgrad aus allen Configs von `forecast`.
 */
export function moveStorageValues(db: Database): MigrationNote[] {
  const storages = new Map(storageRows(db).map((row) => [row.id, row]));
  const targets = targetRows(db, "forecast").sort((a, b) => Number(b.enabled) - Number(a.enabled));
  const moved = new Map<string, string[]>();
  for (const target of targets) {
    const storage = storages.get(target.node);
    if (!storage) continue;
    const taken = MOVED.filter((field) => takeValue(storage.settings, target.config, field));
    const keys = taken.map((field) => field.key);
    if (keys.length > 0) moved.set(storage.id, [...(moved.get(storage.id) ?? []), ...keys]);
  }
  for (const id of moved.keys()) saveSettings(db, storages.get(id) as StorageRow);
  for (const target of targets) dropKeys(db, target, DROPPED);
  return [...moved].map(([storage, fields]) => ({
    ...{ level: "info", msg: "storage settings moved" },
    fields: { storage, fields: fields.join(",") },
  }));
}

/** Übernimmt einen gültigen Wert, wenn der Speicher noch keinen hat */
function takeValue(
  settings: Record<string, unknown>,
  config: Record<string, unknown>,
  field: SettingField,
): boolean {
  const value = config[field.key];
  if (settings[field.key] !== undefined || typeof value !== "number") return false;
  if (valueError(field, value) !== null) return false;
  settings[field.key] = value;
  return true;
}

/** Ziele einer Strategie von `strategy-battery` */
export function targetRows(db: Database, strategy: string): TargetRow[] {
  const rows = db
    .prepare("SELECT node, enabled, config FROM strategy_targets WHERE addon = ? AND strategy = ?")
    .all(ADDON, strategy) as Record<string, unknown>[];
  return rows.map((row) => ({
    ...{ strategy, node: String(row.node), enabled: row.enabled === 1 },
    config: parsed(row.config),
  }));
}

/** Speicher mit ihren Settings */
export function storageRows(db: Database): StorageRow[] {
  const rows = db
    .prepare("SELECT id, settings FROM assets WHERE function = 'storage' ORDER BY sort, id")
    .all() as Record<string, unknown>[];
  return rows.map((row) => ({ id: String(row.id), settings: parsed(row.settings) }));
}

export function saveSettings(db: Database, storage: StorageRow): void {
  db.prepare("UPDATE assets SET settings = ? WHERE id = ?").run(
    JSON.stringify(storage.settings),
    storage.id,
  );
}

/** Entfernt Schlüssel aus der Config eines Ziels; schreibt nur bei einer Änderung */
export function dropKeys(db: Database, target: TargetRow, keys: readonly string[]): void {
  const present = keys.filter((key) => Object.hasOwn(target.config, key));
  if (present.length === 0) return;
  for (const key of present) delete target.config[key];
  db.prepare(
    "UPDATE strategy_targets SET config = ? WHERE addon = ? AND strategy = ? AND node = ?",
  ).run(JSON.stringify(target.config), ADDON, target.strategy, target.node);
}

function parsed(text: unknown): Record<string, unknown> {
  const value: unknown = JSON.parse(String(text));
  return isRecord(value) ? value : {};
}

/** Listen der Strategien, die zu „Halten, solange läuft“ am Speicher werden */
const HOLD_LISTS = [
  { strategy: "battery", key: "holdWhile" },
  { strategy: "forecast", key: "exclude" },
] as const;
const ORDER_KEY = "control.strategyOrder";

/**
 * Migration 013: `holdWhile` von `battery` und `exclude` von `forecast` gehen vereinigt an den
 * Speicher, wenn Ziel und Addon aktiv sind (sonst `warn`-Note); beide fallen aus den Configs. Ziele
 * von `battery` auf Verbrauchern werden zu `socSwitch`, das in der Reihenfolge hinter `battery` kommt.
 */
export function splitBatteryStrategy(db: Database): MigrationNote[] {
  const notes = moveHoldLists(db);
  notes.push(...moveConsumerTargets(db));
  insertOrder(db);
  return notes;
}

function moveHoldLists(db: Database): MigrationNote[] {
  const active = addonEnabled(db);
  const consumers = consumerIds(db);
  const storages = new Map(storageRows(db).map((row) => [row.id, row]));
  const notes: MigrationNote[] = [];
  const moved = new Map<string, Set<string>>();
  for (const { strategy, key } of HOLD_LISTS) {
    for (const target of targetRows(db, strategy)) {
      const storage = storages.get(target.node);
      const ids = idList(target.config[key]).filter((id) => consumers.has(id));
      if (storage && ids.length > 0) {
        if (target.enabled && active) addAll(moved, storage.id, ids);
        else notes.push(droppedNote(storage.id, ids, strategy, active));
      }
      dropKeys(db, target, [key]);
    }
  }
  for (const [id, ids] of moved) notes.push(mergeHoldList(db, storages.get(id) as StorageRow, ids));
  return notes;
}

/** Vereinigt die Liste mit der am Speicher (bestehende Einträge zuerst) */
function mergeHoldList(db: Database, storage: StorageRow, ids: Set<string>): MigrationNote {
  const merged = [...new Set([...idList(storage.settings.holdWhile), ...ids])];
  storage.settings.holdWhile = merged;
  saveSettings(db, storage);
  return {
    ...{ level: "info", msg: "hold list moved" },
    fields: { storage: storage.id, consumers: [...ids].join(",") },
  };
}

function droppedNote(
  storage: string,
  ids: string[],
  strategy: string,
  addonActive: boolean,
): MigrationNote {
  const cause = addonActive ? "inactive" : "addon-inactive";
  return {
    ...{ level: "warn", msg: "hold list dropped" },
    fields: { storage, consumers: ids.join(","), strategy, cause },
  };
}

/** Ziele von `battery` auf Verbrauchern → `socSwitch`; ein vorhandenes `socSwitch`-Ziel geht vor */
function moveConsumerTargets(db: Database): MigrationNote[] {
  const consumers = consumerIds(db);
  const targets = targetRows(db, "battery").filter((target) => consumers.has(target.node));
  if (targets.length === 0) return [];
  db.prepare(
    `UPDATE OR IGNORE strategy_targets SET strategy = 'socSwitch'
     WHERE addon = ? AND strategy = 'battery' AND node IN (SELECT id FROM assets WHERE function = 'consumer')`,
  ).run(ADDON);
  const left = db
    .prepare(
      `DELETE FROM strategy_targets WHERE addon = ? AND strategy = 'battery'
       AND node IN (SELECT id FROM assets WHERE function = 'consumer')`,
    )
    .run(ADDON).changes;
  const fields = { from: "battery", to: "socSwitch", count: targets.length - Number(left) };
  const notes: MigrationNote[] = [{ level: "info", msg: "strategy targets moved", fields }];
  if (Number(left) > 0) notes.push(conflictNote(Number(left)));
  return notes;
}

function conflictNote(count: number): MigrationNote {
  const fields = { strategy: "battery", count, cause: "socSwitch-exists" };
  return { level: "warn", msg: "strategy targets dropped", fields };
}

/** `socSwitch` direkt hinter `battery`, wenn `battery` einen Rang hat und `socSwitch` noch nicht */
function insertOrder(db: Database): void {
  const row = db.prepare("SELECT value FROM settings WHERE key = ?").get(ORDER_KEY);
  if (!row) return;
  const order = JSON.parse(String(row.value)) as unknown;
  if (!Array.isArray(order)) return;
  const at = order.indexOf(`${ADDON}/battery`);
  if (at < 0 || order.includes(`${ADDON}/socSwitch`)) return;
  order.splice(at + 1, 0, `${ADDON}/socSwitch`);
  db.prepare("UPDATE settings SET value = ? WHERE key = ?").run(JSON.stringify(order), ORDER_KEY);
}

function addonEnabled(db: Database): boolean {
  const row = db.prepare("SELECT enabled FROM addons WHERE id = ?").get(ADDON);
  return row?.enabled === 1;
}

function consumerIds(db: Database): Set<string> {
  const rows = db.prepare("SELECT id FROM assets WHERE function = 'consumer'").all();
  return new Set(rows.map((row) => String(row.id)));
}

function idList(value: unknown): string[] {
  return Array.isArray(value) ? value.map(String) : [];
}

function addAll(map: Map<string, Set<string>>, key: string, values: readonly string[]): void {
  const set = map.get(key) ?? new Set<string>();
  for (const value of values) set.add(value);
  map.set(key, set);
}
