// „Halten, solange läuft“ (`settings.holdWhile`, → ADR-039): Einträge entfernen, die kein Verbraucher
// mehr sind
import type { AssetRepo } from "./asset-repo.js";

/** Nimmt die IDs aus den Listen aller Speicher; leere Listen entfallen */
export function removeFromHoldLists(
  repo: Pick<AssetRepo, "list" | "update">,
  ids: readonly string[],
): void {
  for (const asset of repo.list().filter((each) => each.function === "storage")) {
    const list = asset.settings.holdWhile;
    if (!Array.isArray(list) || !list.some((id) => ids.includes(String(id)))) continue;
    const settings = { ...asset.settings };
    const kept = list.filter((id) => !ids.includes(String(id)));
    if (kept.length > 0) settings.holdWhile = kept;
    else delete settings.holdWhile;
    repo.update({ ...asset, settings });
  }
}
