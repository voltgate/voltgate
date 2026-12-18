import type { AddonInfo, AddonTier } from "@voltgate/sdk/schema";
import { describe, expect, it } from "vitest";
import {
  categoryIcon,
  categoryOf,
  deviceCounts,
  groupAddons,
  originOf,
  updatesOf,
} from "../src/pages/addons/addon-model.js";

type AddonSource = AddonInfo["source"];

const addon = (id: string, categories: AddonInfo["categories"], update: string | null = null) =>
  ({ id, categories, update }) as AddonInfo;

describe("Modell der Seite Addons", () => {
  it("gruppiert in fester Reihenfolge und lässt leere Gruppen weg", () => {
    const groups = groupAddons([
      addon("solar-page", ["view"]),
      addon("shelly", ["device"]),
      addon("tariff", ["function"]),
      addon("tibber", ["device", "function"]),
    ]);
    expect(groups.map((g) => [g.category, g.addons.map((a) => a.id)])).toEqual([
      ["device", ["shelly", "tibber"]],
      ["function", ["tariff"]],
      ["view", ["solar-page"]],
    ]);
    expect(categoryOf(["locale", "view"])).toBe("view");
    expect(categoryOf([])).toBe("function");
  });

  it("wählt das Icon nach der ersten Kategorie", () => {
    expect(categoryIcon(["device"])).toBe("plug");
    expect(categoryIcon(["function"])).toBe("sparkle");
    expect(categoryIcon(["view"])).toBe("tiles");
    expect(categoryIcon(["locale"])).toBe("globe");
  });

  it("leitet die Herkunft aus Quelle und Stufe ab", () => {
    const tiers: AddonTier[] = ["official", "community", "third-party", "local"];
    const sources: AddonSource[] = ["bundled", "upload", "folder", "catalog"];
    const table = sources.flatMap((source) =>
      tiers.map((tier) => `${source}/${tier} → ${originOf({ source, tier }).origin}`),
    );
    expect(table).toEqual([
      "bundled/official → bundled",
      "bundled/community → bundled",
      "bundled/third-party → bundled",
      "bundled/local → bundled",
      "upload/official → local",
      "upload/community → local",
      "upload/third-party → local",
      "upload/local → local",
      "folder/official → local",
      "folder/community → local",
      "folder/third-party → local",
      "folder/local → local",
      "catalog/official → official",
      "catalog/community → community",
      "catalog/third-party → third-party",
      "catalog/local → local",
    ]);
    expect(originOf({ source: "catalog", tier: "official" }).variant).toBe("info");
    expect(originOf({ source: "catalog", tier: "third-party" }).variant).toBe("danger");
    expect(originOf({ source: "upload", tier: "local" }).variant).toBe("warning");
    expect(originOf({ source: "bundled", tier: "official" }).variant).toBe("neutral");
  });

  it("zählt Geräte je Addon und findet Updates", () => {
    const counts = deviceCounts([{ addon: "shelly" }, { addon: "shelly" }, { addon: "tapo" }]);
    expect([...counts]).toEqual([
      ["shelly", 2],
      ["tapo", 1],
    ]);
    const updates = updatesOf([addon("a", ["device"], "1.1.0"), addon("b", ["device"])]);
    expect(updates.map((a) => a.id)).toEqual(["a"]);
  });
});
