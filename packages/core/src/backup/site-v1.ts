// Anlagenbaum eines Backups der Version 1, umgewandelt mit `convertSite`, ins aktuelle Schema
// schreiben: über die Repositories, anders als die Migration 007 mit eigenem SQL (→ ADR-019)
import type { ConvertedSite } from "@voltgate/sdk/internal";
import { AssetRepo } from "../assets/asset-repo.js";
import { forgetNodes } from "../assets/forget.js";
import type { Database } from "../db/database.js";
import { HouseRepo } from "../house/house-repo.js";

/** Erdgeschoss: die einzige Etage einer umgewandelten Anlage */
const GROUND_FLOOR = { id: "eg", level: 0, name: null };

/** Schreibt Etage, Kreise, Geräte und Netzgrenzen; bereinigt Einträge verworfener Knoten */
export function writeSiteV1(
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
  forgetNodes(
    db,
    converted.dropped.map((d) => d.node),
  );
}
