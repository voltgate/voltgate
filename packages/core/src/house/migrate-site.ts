// Migration 007: alten Anlagenbaum aus `site` in Geräte, Stromkreise und Netzgrenzen umwandeln
// (`convertSite`), dazu eine Etage (Erdgeschoss). Einträge verworfener Knoten werden gelöscht.
// `writeConvertedSite` nutzt auch der Import eines Backups der Version 1.
import { convertSite, type ConvertedSite } from "@voltgate/sdk/internal";
import type { SiteNode } from "@voltgate/sdk/schema";
import { AssetRepo } from "../assets/asset-repo.js";
import { forgetNodes } from "../assets/forget.js";
import type { Database } from "../db/database.js";
import type { MigrationNote } from "../db/migrate.js";
import { HouseRepo } from "./house-repo.js";

/** Erdgeschoss: die Etage einer neuen bzw. umgewandelten Anlage */
export const GROUND_FLOOR = { id: "eg", level: 0, name: null };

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
  writeConvertedSite(db, converted, created);
  return notesOf(converted);
}

/** Schreibt Etage, Kreise, Geräte und Netzgrenzen; bereinigt Einträge verworfener Knoten */
export function writeConvertedSite(
  db: Database,
  converted: ConvertedSite,
  created: ReadonlyMap<string, number>,
): void {
  const house = new HouseRepo(db);
  const assets = new AssetRepo(db);
  house.insertFloor(GROUND_FLOOR);
  for (const circuit of converted.circuits) house.insertCircuit({ ...circuit, meter: null });
  for (const asset of converted.assets)
    assets.insert({ ...asset, icon: null, room: null, created: created.get(asset.device) ?? 0 });
  for (const circuit of converted.circuits.filter((c) => c.meter !== null))
    house.updateCircuit(circuit);
  house.setGrid(converted.grid);
  const dropped = converted.dropped.map((d) => d.node);
  forgetNodes(db, dropped);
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
