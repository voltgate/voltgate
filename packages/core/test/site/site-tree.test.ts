import type { DatapointEntry, SiteNode } from "@voltgate/sdk/schema";
import { describe, expect, it } from "vitest";
import { computeLive } from "../../src/site/live.js";
import { SiteTree } from "../../src/site/site-tree.js";

function node(
  id: string,
  type: SiteNode["type"],
  parent: string | null,
  extra: Partial<SiteNode> = {},
): SiteNode {
  return { id, type, name: id, parent, settings: {}, ...extra };
}

const BASE = [
  node("grid", "grid", null, { device: "netz", capability: "meter.power@1" }),
  node("pv", "producer", "grid", { device: "ess", capability: "meter.power@1" }),
  node("akku", "storage", "grid", { device: "ess", capability: "battery@1" }),
  node("kreis", "circuit", "grid", { settings: { maxCurrent: 16 } }),
  node("trockner", "consumer", "kreis", { device: "plug", capability: "switch@1" }),
];

describe("SiteTree", () => {
  it("liefert Pfad zur Wurzel und Kinder", () => {
    const tree = new SiteTree(BASE);
    expect(tree.pathToRoot("trockner").map((n) => n.id)).toEqual(["trockner", "kreis", "grid"]);
    expect(tree.children("grid").map((n) => n.id)).toEqual(["pv", "akku", "kreis"]);
    expect(tree.root?.id).toBe("grid");
  });
});

describe("Werte der Anlage", () => {
  const values: Record<string, number> = {
    "netz meter.power@1 power": -500,
    "ess meter.power@1 power": 4000,
    "ess battery@1 power": -1200,
    "ess battery@1 soc": 55,
    "plug meter.power@1 power": 1800,
  };
  const read = (device: string, capability: string, key: string) => {
    const value = values[`${device} ${capability} ${key}`];
    if (value === undefined) return undefined;
    return { device, capability, key, value, ts: 0, quality: "good" } satisfies DatapointEntry;
  };

  it("berechnet Knoten und Haus mit Vorzeichen", () => {
    const live = computeLive(BASE, read, 1000);
    const byId = Object.fromEntries(live.nodes.map((n) => [n.id, n]));
    expect(byId.akku).toMatchObject({ power: -1200, soc: 55, quality: "good" });
    expect(byId.trockner).toMatchObject({ power: 1800 });
    expect(byId.kreis).toMatchObject({ power: null, quality: null });
    // Netz −500 + PV 4000 + Batterie −1200 − Verbraucher 1800 = 500
    expect(live.home).toBe(500);
  });

  it("hat ohne Netzwert keinen Hausverbrauch", () => {
    expect(computeLive([node("grid", "grid", null), ...BASE.slice(1)], read, 0).home).toBeNull();
  });

  it("zieht eine Steckdose ohne guten Wert nicht ab, ohne guten PV-Wert gibt es kein Haus", () => {
    const outage = (failed: string) => (device: string, capability: string, key: string) => {
      const entry = read(device, capability, key);
      return entry && device === failed ? { ...entry, quality: "stale" as const } : entry;
    };
    expect(computeLive(BASE, outage("plug"), 0).home).toBe(2300);
    expect(computeLive(BASE, outage("ess"), 0).home).toBeNull();
  });
});
