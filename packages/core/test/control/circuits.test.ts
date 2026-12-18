import type { SiteNode } from "@voltgate/sdk/schema";
import { describe, expect, it } from "vitest";
import { limitLoads } from "../../src/control/circuits.js";
import type { NodeReadings, ProcessImage, Reading } from "../../src/control/process-image.js";

const node = (
  id: string,
  type: SiteNode["type"],
  parent: string | null,
  settings: Record<string, unknown> = {},
  device?: string,
): SiteNode => ({ id, type, name: id, parent, settings, ...(device ? { device } : {}) });

/** Abbild aus `<knoten>` → `{power, currents?}` (meter.power@1) */
function image(values: Record<string, { power: number; currents?: number[] }>): ProcessImage {
  const nodes = new Map<string, NodeReadings>();
  for (const [id, { power, currents }] of Object.entries(values)) {
    const readings = new Map<string, Reading>([
      ["meter.power@1/power", { value: power, quality: "good", ts: 0 }],
    ]);
    if (currents)
      readings.set("meter.power@1/currents", { value: currents, quality: "good", ts: 0 });
    nodes.set(id, readings);
  }
  return { ts: 0, nodes };
}

const NODES = [
  node("netz", "grid", null, { maxCurrent: 35, maxPower: 24_000 }, "zaehler"),
  node("garage", "circuit", "netz", { maxCurrent: 16, maxPower: null }),
  node("wallbox", "consumer", "garage", {}, "wb"),
  node("keller", "circuit", "netz", { maxCurrent: null, maxPower: 3000 }, "uv"),
  node("trockner", "consumer", "keller", {}, "plug"),
  node("ohne", "circuit", "netz"),
];

describe("limitLoads", () => {
  it("Netz mit Phasenströmen, Kreis ohne Zähler als Summe der Kinder, Kreis mit Zähler geschätzt", () => {
    const loads = limitLoads(
      NODES,
      image({
        netz: { power: 9000, currents: [14.2, 12, 13.5] },
        wallbox: { power: 7360 },
        keller: { power: 2300 },
        trockner: { power: 2000 },
      }),
      ["garage"],
    );
    expect(loads).toEqual([
      {
        ...{ node: "netz", maxCurrent: 35, maxPower: 24_000, w: 9000, a: 14.2 },
        ...{ currents: [14.2, 12, 13.5], limiting: false },
      },
      {
        ...{ node: "garage", maxCurrent: 16, maxPower: null, w: 7360, a: 32 },
        ...{ currents: null, limiting: true },
      },
      {
        ...{ node: "keller", maxCurrent: null, maxPower: 3000, w: 2300, a: 10 },
        ...{ currents: null, limiting: false },
      },
    ]);
  });

  it("Knoten ohne Grenze fehlen; ohne Werte ist die Last 0", () => {
    const loads = limitLoads(NODES, image({}), []);
    expect(loads.map((load) => load.node)).toEqual(["netz", "garage", "keller"]);
    expect(loads.every((load) => load.w === 0 && load.a === 0 && !load.limiting)).toBe(true);
  });
});
