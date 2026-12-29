import { describe, expect, it } from "vitest";
import type { AssetRecord } from "../../src/assets/asset-repo.js";
import { removeFromHoldLists } from "../../src/assets/hold-lists.js";

const asset = (
  id: string,
  fn: AssetRecord["function"],
  settings: AssetRecord["settings"],
): AssetRecord => ({
  ...{ id, device: id, function: fn, name: id, icon: null, room: null, circuit: null },
  ...{ switchable: false, settings, sort: 0, created: 0 },
});

/** Entfernt `ids` und liefert die geänderten Geräte mit ihren neuen Settings */
function removed(assets: AssetRecord[], ids: string[]) {
  const updates: [string, AssetRecord["settings"]][] = [];
  const repo = {
    list: () => assets,
    update: (each: AssetRecord) => void updates.push([each.id, each.settings]),
  };
  removeFromHoldLists(repo, ids);
  return updates;
}

describe("removeFromHoldLists", () => {
  it("nimmt die IDs aus den Listen aller Speicher, übrige Settings bleiben", () => {
    const assets = [
      asset("a", "storage", { holdWhile: ["wallbox", "herd"], reserveSoc: 20 }),
      asset("b", "storage", { holdWhile: ["herd", "wallbox", "pumpe"] }),
    ];
    expect(removed(assets, ["wallbox", "pumpe"])).toEqual([
      ["a", { holdWhile: ["herd"], reserveSoc: 20 }],
      ["b", { holdWhile: ["herd"] }],
    ]);
  });

  it("eine leere Liste entfällt", () => {
    const assets = [asset("a", "storage", { holdWhile: ["wallbox"], reserveSoc: 20 })];
    expect(removed(assets, ["wallbox"])).toEqual([["a", { reserveSoc: 20 }]]);
  });

  it("ohne Treffer und ohne Liste keine Änderung", () => {
    const assets = [
      asset("a", "storage", { holdWhile: ["herd"] }),
      asset("b", "storage", {}),
      asset("c", "storage", { holdWhile: "wallbox" }),
    ];
    expect(removed(assets, ["wallbox"])).toEqual([]);
    expect(removed(assets, [])).toEqual([]);
  });

  it("andere Funktionen bleiben unberührt", () => {
    expect(removed([asset("x", "consumer", { holdWhile: ["wallbox"] })], ["wallbox"])).toEqual([]);
  });
});
