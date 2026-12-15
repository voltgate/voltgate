import type { SiteNode } from "@voltgate/sdk/schema";
import { describe, expect, it } from "vitest";
import {
  applyValues,
  draftValues,
  nodeForm,
  nodeId,
  nodeSchema,
  removeNode,
  reorder,
  subtree,
  upsert,
} from "../src/model.js";

const node = (id: string, type: SiteNode["type"], parent: string | null): SiteNode => ({
  id,
  type,
  name: id.toUpperCase(),
  parent,
  settings: {},
});

const NODES: SiteNode[] = [
  node("netz", "grid", null),
  node("garage", "circuit", "netz"),
  node("wallbox", "consumer", "garage"),
  node("pv", "producer", "netz"),
];

describe("view-site model", () => {
  it("leitet eindeutige Kennungen aus Namen ab", () => {
    expect(nodeId("Wärmepumpe Süd", [])).toBe("waermepumpe-sued");
    expect(nodeId("Wärmepumpe", ["waermepumpe"])).toBe("waermepumpe-2");
    expect(nodeId("!!!", [])).toBe("knoten");
  });

  it("bietet als Elternknoten nur Container außerhalb des eigenen Teilbaums", () => {
    expect([...subtree(NODES, "garage")].sort()).toEqual(["garage", "wallbox"]);
    const fields = nodeSchema(NODES[1], NODES).fields;
    const parent = fields.find((field) => field.key === "parent");
    expect(parent?.type === "select" && parent.options.map((o) => o.value)).toEqual(["netz"]);
    expect(fields.map((field) => field.key)).toContain("maxCurrent");
    expect(nodeSchema(NODES[0], NODES).fields.map((field) => field.key)).not.toContain("parent");
  });

  it("liefert nur Werte der Felder im Schema", () => {
    const grid = nodeForm(NODES[0], NODES);
    expect(Object.keys(grid.values).sort()).toEqual(["capability", "device", "name"]);
    const circuit = nodeForm({ ...NODES[1], settings: { maxCurrent: 16 } }, NODES);
    expect(circuit.values).toMatchObject({ type: "circuit", parent: "netz", maxCurrent: 16 });
  });

  it("führt den Vorrang der Batterie als Setting des Speichers", () => {
    const storage = node("akku", "storage", "netz");
    expect(nodeForm(storage, NODES).schema.fields.map((f) => f.key)).toContain("priorityUntilSoc");
    const applied = applyValues(storage, { ...draftValues(storage), priorityUntilSoc: 0 });
    expect(applied.settings).toEqual({ priorityUntilSoc: 0 });
  });

  it("übernimmt Formularwerte und ersetzt unpassende Capabilities", () => {
    const draft = node("wp", "consumer", "netz");
    const values = {
      ...draftValues(draft),
      type: "storage",
      device: "akku",
      capability: "switch@1",
    };
    const applied = applyValues(draft, values);
    expect(applied).toMatchObject({ type: "storage", device: "akku", capability: "battery@1" });
    const circuit = applyValues(NODES[1], {
      ...draftValues(NODES[1]),
      maxCurrent: 32,
      maxPower: 0,
    });
    expect(circuit.settings).toEqual({ maxCurrent: 32 });
    expect(circuit.device).toBeUndefined();
  });

  it("ergänzt, löscht und sortiert Knoten", () => {
    const added = upsert(NODES, node("speicher", "storage", "netz"));
    expect(added).toHaveLength(5);
    expect(upsert(added, { ...added[4], name: "Akku" })[4]?.name).toBe("Akku");
    const removed = removeNode(NODES, "garage");
    expect(removed.find((each) => each.id === "wallbox")?.parent).toBe("netz");
    expect(reorder(NODES, ["pv", "garage"]).map((each) => each.id)).toEqual([
      "netz",
      "pv",
      "wallbox",
      "garage",
    ]);
  });
});
