import type { DatapointEntry, SiteNode } from "@voltgate/sdk/schema";
import { describe, expect, it } from "vitest";
import { computeLive, homePower } from "../../src/site/live.js";
import { SiteTree } from "../../src/site/site-tree.js";

function node(
  id: string,
  type: SiteNode["type"],
  parent: string | null,
  extra: Partial<SiteNode> = {},
): SiteNode {
  return { id, type, name: id, parent, settings: {}, ...extra };
}

const DEVICES: Record<string, string[]> = {
  netz: ["meter.power@1"],
  ess: ["meter.power@1", "battery@1", "battery.control@1"],
  plug: ["switch@1", "meter.power@1"],
};
const lookup = (id: string) => DEVICES[id];

const BASE = [
  node("grid", "grid", null, { device: "netz", capability: "meter.power@1" }),
  node("pv", "producer", "grid", { device: "ess", capability: "meter.power@1" }),
  node("akku", "storage", "grid", { device: "ess", capability: "battery@1" }),
  node("kreis", "circuit", "grid", { settings: { maxCurrent: 16 } }),
  node("trockner", "consumer", "kreis", { device: "plug", capability: "switch@1" }),
];

function codes(nodes: SiteNode[]) {
  return new SiteTree(nodes).validate(lookup).map((i) => `${i.node}:${i.field}:${i.code}`);
}

describe("SiteTree", () => {
  it("akzeptiert einen gültigen Baum; ein Gerät darf zwei Knoten bedienen", () => {
    expect(codes(BASE)).toEqual([]);
  });

  it("verlangt genau eine Wurzel", () => {
    expect(codes(BASE.slice(1).map((n) => ({ ...n, parent: null })))).toContain(
      ":nodes:grid-missing",
    );
    expect(codes([...BASE, node("grid2", "grid", null)])).toEqual(["grid2:type:grid-duplicate"]);
  });

  it("erkennt Zyklen und ungültige Eltern", () => {
    const cycle = [...BASE, node("a", "circuit", "b"), node("b", "circuit", "a")];
    expect(codes(cycle)).toEqual(["a:parent:cycle", "b:parent:cycle"]);
    expect(codes([...BASE, node("x", "consumer", "pv")])).toEqual(["x:parent:parent-invalid"]);
    expect(codes([...BASE, node("y", "consumer", "nirgends")])).toEqual([
      "y:parent:parent-unknown",
    ]);
  });

  it("prüft Capability und Gerät eines Knotens", () => {
    const wrong = node("x", "storage", "grid", { device: "netz", capability: "switch@1" });
    const missing = node("y", "producer", "grid", { device: "plug", capability: "meter.power@1" });
    const noBattery = node("z", "storage", "grid", { device: "netz", capability: "battery@1" });
    const unknown = node("u", "producer", "grid", { device: "weg", capability: "meter.power@1" });
    expect(codes([...BASE, wrong])).toEqual(["x:capability:capability-invalid"]);
    expect(codes([...BASE, noBattery])).toEqual(["z:capability:capability-not-provided"]);
    expect(codes([...BASE, unknown])).toEqual(["u:device:device-unknown"]);
    expect(codes([...BASE, missing])).toEqual([]);
    const twice = node("pv2", "producer", "grid", { device: "ess", capability: "meter.power@1" });
    expect(codes([...BASE, twice])).toEqual(["pv2:device:device-duplicate"]);
  });

  it("prüft die Grenzen eines Stromkreises", () => {
    const bad = node("k2", "circuit", "grid", { settings: { maxCurrent: -1 } });
    expect(codes([...BASE, bad])).toEqual(["k2:settings:settings-invalid"]);
  });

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
    expect(
      homePower([{ id: "g", type: "grid", name: "g", parent: null, power: null, quality: null }]),
    ).toBeNull();
  });
});
