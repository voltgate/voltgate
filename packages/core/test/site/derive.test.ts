import { convertSite, type AssetFn } from "@voltgate/sdk/internal";
import type { Circuit, SiteNode } from "@voltgate/sdk/schema";
import { describe, expect, it } from "vitest";
import type { AssetRecord } from "../../src/assets/asset-repo.js";
import { deriveNodes, GRID_NODE_ID, type DeriveInput } from "../../src/site/derive.js";

const PROVIDES: Record<string, string[]> = {
  netz: ["meter.power@1"],
  pv: ["meter.power@1"],
  wallbox: ["charger@1", "charger.phases@1", "meter.power@1"],
  plug: ["switch@1", "meter.power@1"],
  ess: ["battery@1", "battery.control@1", "meter.power@1"],
  uv: ["meter.power@1"],
  tarif: ["tariff@1"],
};

let sort = 0;
function asset(id: string, fn: AssetFn, extra: Partial<AssetRecord> = {}): AssetRecord {
  return {
    ...{ id, device: id, function: fn, name: id.toUpperCase(), icon: null, room: null },
    ...{ circuit: null, switchable: false, settings: {}, sort: sort++, created: 1 },
    ...extra,
  };
}

function circuit(id: string, extra: Partial<Circuit> = {}): Circuit {
  return {
    ...{ id, name: id, parent: null, maxCurrent: null, maxPower: null, meter: null },
    sort: sort++,
    ...extra,
  };
}

function derive(input: Partial<DeriveInput>) {
  return deriveNodes({
    ...{ assets: [], circuits: [], grid: {} },
    provides: (device) => PROVIDES[device],
    ...input,
  });
}

describe("deriveNodes", () => {
  it("ohne Geräte, Kreise und Grenzen gibt es keinen Baum", () => {
    expect(derive({ assets: [asset("tarif", "service")] })).toEqual([]);
  });

  it("Netz-Gerät als Wurzel mit den Grenzen des Hauses, Geräte darunter", () => {
    const nodes = derive({
      assets: [asset("netz", "grid"), asset("pv", "producer")],
      grid: { maxCurrent: 35 },
    });
    expect(nodes).toEqual([
      {
        ...{ id: "netz", type: "grid", name: "NETZ", parent: null, device: "netz" },
        ...{ capability: "meter.power@1", settings: { maxCurrent: 35 } },
      },
      {
        ...{ id: "pv", type: "producer", name: "PV", parent: "netz", device: "pv" },
        ...{ capability: "meter.power@1", settings: {} },
      },
    ]);
  });

  it("ohne Netz-Gerät der reservierte Netzknoten `grid` ohne Gerät", () => {
    const nodes = derive({ assets: [asset("pv", "producer")] });
    expect(nodes[0]).toEqual({
      ...{ id: GRID_NODE_ID, type: "grid", name: "Netzanschluss", parent: null, settings: {} },
    });
    expect(nodes[1]?.parent).toBe(GRID_NODE_ID);
    expect(derive({ grid: { maxPower: 11000 } })).toHaveLength(1);
  });

  it("Kreise mit Grenzen und Zähler; der Zähler ist kein eigener Knoten", () => {
    const nodes = derive({
      assets: [
        asset("netz", "grid"),
        asset("uv", "measurement"),
        asset("wallbox", "consumer", { circuit: "sub", switchable: true, sort: 100 }),
      ],
      circuits: [
        circuit("garage", { maxPower: 11000, meter: "uv" }),
        circuit("sub", { parent: "garage", maxCurrent: 16 }),
      ],
    });
    expect(nodes.map((n) => [n.id, n.type, n.parent, n.device, n.capability])).toEqual([
      ["netz", "grid", null, "netz", "meter.power@1"],
      ["garage", "circuit", "netz", "uv", "meter.power@1"],
      ["sub", "circuit", "garage", undefined, undefined],
      ["wallbox", "consumer", "sub", "wallbox", "charger@1"],
    ]);
    expect(nodes[1]?.settings).toEqual({ maxPower: 11000 });
    expect(nodes[2]?.settings).toEqual({ maxCurrent: 16 });
  });

  it("Verbraucher ohne Erlaubnis nur als Messung; Speicher mit Settings", () => {
    const nodes = derive({
      assets: [
        asset("plug", "consumer"),
        asset("wallbox", "consumer", { switchable: true }),
        asset("ess", "storage", { settings: { priorityUntilSoc: 40 } }),
      ],
    });
    const byId = new Map(nodes.map((n) => [n.id, n]));
    expect(byId.get("plug")?.capability).toBe("meter.power@1");
    expect(byId.get("wallbox")?.capability).toBe("charger@1");
    expect(byId.get("ess")).toMatchObject({
      capability: "battery@1",
      settings: { priorityUntilSoc: 40 },
    });
  });

  it("ohne passende Capability fehlt `capability`, ohne bekannten Typ gilt die übliche", () => {
    const nodes = derive({
      assets: [asset("tarif", "producer"), asset("weg", "consumer", { switchable: true })],
    });
    const byId = new Map(nodes.map((n) => [n.id, n]));
    expect(byId.get("tarif")?.capability).toBeUndefined();
    expect(byId.get("weg")?.capability).toBe("switch@1");
  });

  it("Kreise und Geräte gemischt nach `sort`", () => {
    const nodes = derive({
      assets: [asset("pv", "producer", { sort: 5 }), asset("plug", "consumer", { sort: 1 })],
      circuits: [circuit("keller", { sort: 3 })],
    });
    expect(nodes.map((n) => n.id)).toEqual(["grid", "plug", "keller", "pv"]);
  });

  it("der migrierte Baum entspricht dem ursprünglichen (Messpunkt-Container als Kreis)", () => {
    const node = (id: string, type: SiteNode["type"], parent: string | null, extra = {}) => ({
      ...{ id, type, name: id.toUpperCase(), parent, settings: {} },
      ...extra,
    });
    const original: SiteNode[] = [
      node("netz", "grid", null, {
        ...{ device: "netz", capability: "meter.power@1", settings: { maxCurrent: 35 } },
      }),
      node("pv", "producer", "netz", { device: "pv", capability: "meter.power@1" }),
      node("garage", "circuit", "netz", { settings: { maxPower: 11000 } }),
      node("wallbox", "consumer", "garage", { device: "wallbox", capability: "charger@1" }),
      node("uv", "measurement", "netz", { device: "uv", capability: "meter.power@1" }),
      node("plug", "consumer", "uv", { device: "plug", capability: "switch@1" }),
      node("ess", "storage", "netz", {
        ...{ device: "ess", capability: "battery@1", settings: { priorityUntilSoc: 20 } },
      }),
    ];
    const converted = convertSite(original, new Set(Object.keys(PROVIDES)));
    const assets = converted.assets.map((a) => ({ ...a, icon: null, room: null, created: 1 }));
    const circuits = converted.circuits.map((c) => ({ ...c }));
    const nodes = derive({ assets, circuits, grid: converted.grid });
    const byId = (list: readonly SiteNode[]) => new Map(list.map((n) => [n.id, n]));
    const derived = byId(nodes);
    // Messpunkt mit Kindern: jetzt ein Kreis mit dem Messgerät als Zähler
    expect(derived.get("uv")).toEqual({
      ...{ id: "uv", type: "circuit", name: "UV", parent: "netz", settings: {} },
      ...{ device: "uv", capability: "meter.power@1" },
    });
    for (const [id, expected] of byId(original)) {
      if (id === "uv") continue;
      expect(derived.get(id), id).toEqual(expected);
    }
    expect(nodes).toHaveLength(original.length);
  });
});
