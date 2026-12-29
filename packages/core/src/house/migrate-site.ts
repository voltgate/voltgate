// Migration 007: alten Anlagenbaum aus `site` in Geräte, Stromkreise und Netzgrenzen umwandeln
// (`convertSite`), dazu eine Etage (Erdgeschoss). Einträge verworfener Knoten werden gelöscht.
// Eigenes SQL auf dem Schema 007 statt der Repositories, denn die ändern sich mit späteren Versionen
// (→ ADR-019). Der Import eines Backups der Version 1 nutzt `backup/site-v1.ts`.
import {
  convertSite,
  type ConvertedAsset,
  type ConvertedCircuit,
  type ConvertedSite,
} from "@voltgate/sdk/internal";
import type { SiteNode } from "@voltgate/sdk/schema";
import type { Database } from "../db/database.js";
import type { MigrationNote } from "../db/migrate.js";

/** Objekte je Verbraucher in `settings` */
const CONSUMER_KEYS = ["control.consumers", "control.manualReverts", "control.consumerTimes"];
const ORDER_KEY = "control.order";

export function migrateSite(db: Database): MigrationNote[] {
  const row = db.prepare("SELECT nodes FROM site WHERE id = 1").get();
  const nodes = row ? (JSON.parse(String(row.nodes)) as SiteNode[]) : [];
  const created = new Map(
    db
      .prepare("SELECT id, created FROM devices")
      .all()
      .map((r) => [String(r.id), Number(r.created)]),
  );
  const converted = convertSite(nodes, new Set(created.keys()));
  writeSite(db, converted, created);
  forgetDropped(
    db,
    converted.dropped.map((d) => d.node),
  );
  return notesOf(converted);
}

/** Kreise zuerst ohne Zähler, denn Kreise und Geräte verweisen gegenseitig aufeinander */
function writeSite(db: Database, site: ConvertedSite, created: ReadonlyMap<string, number>): void {
  db.prepare("INSERT INTO floors (id, level, name) VALUES ('eg', 0, NULL)").run();
  insertCircuits(db, site.circuits);
  insertAssets(db, site.assets, created);
  const setMeter = db.prepare("UPDATE circuits SET meter = ? WHERE id = ?");
  for (const { id, meter } of site.circuits) if (meter !== null) setMeter.run(meter, id);
  if (Object.keys(site.grid).length > 0) writeSetting(db, "house.grid", site.grid);
}

function insertCircuits(db: Database, circuits: readonly ConvertedCircuit[]): void {
  const insert = db.prepare(
    `INSERT INTO circuits (id, name, parent, max_current, max_power, meter, sort)
     VALUES (?, ?, ?, ?, ?, NULL, ?)`,
  );
  for (const c of circuits) insert.run(c.id, c.name, c.parent, c.maxCurrent, c.maxPower, c.sort);
}

function insertAssets(
  db: Database,
  assets: readonly ConvertedAsset[],
  created: ReadonlyMap<string, number>,
): void {
  const insert = db.prepare(
    `INSERT INTO assets (id, device, function, name, icon, room, circuit, switchable, settings, sort,
     created) VALUES (?, ?, ?, ?, NULL, NULL, ?, ?, ?, ?, ?)`,
  );
  for (const a of assets) {
    const values = [a.circuit, a.switchable ? 1 : 0, JSON.stringify(a.settings), a.sort];
    insert.run(a.id, a.device, a.function, a.name, ...values, created.get(a.device) ?? 0);
  }
}

/** Modus, Parameter, Zeiten, Priorität und Strategie-Ziele verworfener Knoten löschen */
function forgetDropped(db: Database, ids: readonly string[]): void {
  for (const key of CONSUMER_KEYS) {
    const all = Object.entries(readSetting<Record<string, unknown>>(db, key, {}));
    const kept = all.filter(([id]) => !ids.includes(id));
    if (kept.length !== all.length) writeSetting(db, key, Object.fromEntries(kept));
  }
  const order = readSetting<string[]>(db, ORDER_KEY, []);
  const rest = order.filter((id) => !ids.includes(id));
  if (rest.length !== order.length) writeSetting(db, ORDER_KEY, rest);
  const remove = db.prepare("DELETE FROM strategy_targets WHERE node = ?");
  for (const id of ids) remove.run(id);
}

function readSetting<T>(db: Database, key: string, fallback: T): T {
  const row = db.prepare("SELECT value FROM settings WHERE key = ?").get(key);
  return row ? (JSON.parse(String(row.value)) as T) : fallback;
}

function writeSetting(db: Database, key: string, value: unknown): void {
  db.prepare(
    "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value",
  ).run(key, JSON.stringify(value));
}

function notesOf(converted: ConvertedSite): MigrationNote[] {
  const summary: MigrationNote = {
    level: "info",
    msg: "site converted",
    fields: {
      assets: converted.assets.length,
      circuits: converted.circuits.length,
      dropped: converted.dropped.length,
    },
  };
  const dropped = converted.dropped.map((d): MigrationNote => ({
    level: "warn",
    msg: "site node dropped",
    fields: { node: d.node, type: d.type, reason: d.reason },
  }));
  return [summary, ...dropped];
}
