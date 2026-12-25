// Einträge entfernter Knoten löschen: Modus, Parameter und Priorität der Regelung, Ziele der
// Strategien, „Halten, solange läuft“ der Speicher. Genutzt beim Entfernen eines Geräts, von der
// Migration 007 und vom Backup-Import.
import { ControlStore } from "../control/control-store.js";
import { StrategyRepo } from "../control/strategy-repo.js";
import type { Database } from "../db/database.js";
import { SettingsRepo } from "../db/settings-repo.js";
import { AssetRepo } from "./asset-repo.js";

export function forgetNodes(db: Database, ids: readonly string[]): void {
  if (ids.length === 0) return;
  const settings = new SettingsRepo(db);
  new ControlStore(settings).forget(ids);
  new StrategyRepo(db, settings).removeNodes(ids);
  new AssetRepo(db).removeFromHoldLists(ids);
}
