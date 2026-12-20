// Kennungen und Reihenfolge der Knoten: Geräte und Stromkreise teilen einen Namensraum
import { describe, expect, it } from "vitest";
import { nextNodeSort, uniqueNodeId, type NodeRepos } from "../../src/assets/node-ids.js";

function repos(assets: [string, number][], circuits: [string, number][]): NodeRepos {
  const nodes = (list: [string, number][]) => list.map(([id, sort]) => ({ id, sort }));
  return {
    assets: { list: () => nodes(assets) as never },
    house: { circuits: () => nodes(circuits) as never },
  };
}

describe("uniqueNodeId", () => {
  it("weicht Geräten, Stromkreisen und reservierten Kennungen aus", () => {
    const taken = repos([["wallbox", 0]], [["garage", 1]]);
    expect(uniqueNodeId(taken, "Wallbox")).toBe("wallbox-2");
    expect(uniqueNodeId(taken, "Garage")).toBe("garage-2");
    expect(uniqueNodeId(taken, "Grid")).toBe("grid-2");
    expect(uniqueNodeId(taken, "New")).toBe("new-2");
    expect(uniqueNodeId(taken, "Keller")).toBe("keller");
  });
});

describe("nextNodeSort", () => {
  it("folgt auf die höchste Position von Geräten und Stromkreisen, ohne Knoten 0", () => {
    expect(nextNodeSort(repos([], []))).toBe(0);
    expect(nextNodeSort(repos([["a", 3]], [["b", 7]]))).toBe(8);
    expect(nextNodeSort(repos([["a", 9]], [["b", 2]]))).toBe(10);
  });
});
