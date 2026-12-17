import type { SiteLive } from "@voltgate/sdk/schema";
import { describe, expect, it } from "vitest";
import { flowNodes, type FlowDiagram } from "../src/flow.js";

const LIVE: SiteLive = {
  ts: 0,
  home: 900,
  nodes: [
    { id: "netz", type: "grid", name: "Netz", parent: null, power: -500, quality: "good" },
    { id: "pv", type: "producer", name: "PV", parent: "netz", power: 5800, quality: "good" },
    {
      id: "akku",
      type: "storage",
      name: "Akku",
      parent: "netz",
      power: -1200,
      soc: 82,
      quality: "good",
    },
    { id: "auto", type: "consumer", name: "Auto", parent: "netz", power: 3200, quality: "good" },
    { id: "tief", type: "consumer", name: "Tief", parent: "auto", power: 50, quality: "good" },
  ],
};

const t = (key: string, params?: Record<string, string | number>) =>
  params ? `${key} ${JSON.stringify(params)}` : key;

async function render(live: SiteLive): Promise<FlowDiagram> {
  const el = document.createElement("view-overview-flow") as FlowDiagram;
  el.live = live;
  el.t = t;
  el.locale = "de";
  document.body.append(el);
  await el.updateComplete;
  return el;
}

function powers(el: FlowDiagram) {
  return Object.fromEntries(
    [...el.shadowRoot!.querySelectorAll<SVGGElement>("g[data-node]")].map((g) => [
      g.dataset.node,
      g.dataset.power,
    ]),
  );
}

describe("Energiefluss", () => {
  it("zeigt vier Knoten mit Summen; Verbrauch ist die Bilanz aus Netz, PV und Batterie", async () => {
    const el = await render(LIVE);
    // -500 + 5800 - 1200 = 4100; der verschachtelte Verbraucher zählt nicht doppelt
    expect(powers(el)).toEqual({ pv: "5800", grid: "-500", consumption: "4100", battery: "-1200" });
    const text = el.shadowRoot!.textContent ?? "";
    expect(text).toContain("5,8 kW");
    expect(text).toContain("500 W ↑");
    expect(text).toContain("1,2 kW ↓");
    expect(text).toContain('view-overview.flow.batterySoc {"soc":82}');
  });

  it("zeichnet die Netzlinie gestrichelt und dünner, die übrigen fest mit Breite 4", async () => {
    const el = await render(LIVE);
    const lines = [...el.shadowRoot!.querySelectorAll("line")];
    const grid = lines.find((line) => line.getAttribute("stroke")?.includes("color-grid"))!;
    expect(grid.getAttribute("stroke-dasharray")).toBe("2 7");
    expect(grid.getAttribute("stroke-width")).toBe("2.5");
    const others = lines.filter((line) => line !== grid);
    expect(others.map((line) => line.getAttribute("stroke-width"))).toEqual(["4", "4", "4"]);
  });

  it("lässt PV und Batterie ohne Knoten dieser Art weg", async () => {
    const live: SiteLive = {
      ts: 0,
      home: 300,
      nodes: [
        { id: "netz", type: "grid", name: "Netz", parent: null, power: 300, quality: "good" },
      ],
    };
    expect(flowNodes(live).map((node) => node.id)).toEqual(["grid", "consumption"]);
    const el = await render(live);
    expect(powers(el)).toEqual({ grid: "300", consumption: "300" });
    expect(el.shadowRoot!.textContent).toContain("300 W ↓");
  });

  it("Pfeile: Bezug ↓, Entladen ↑, Ruhe ohne Pfeil", () => {
    const live: SiteLive = {
      ts: 0,
      home: null,
      nodes: [
        { id: "n", type: "grid", name: "N", parent: null, power: 0.4, quality: "good" },
        { id: "b", type: "storage", name: "B", parent: "n", power: 700, quality: "good" },
      ],
    };
    const arrows = Object.fromEntries(flowNodes(live).map((node) => [node.id, node.arrow]));
    expect(arrows).toEqual({ grid: "", consumption: "", battery: "↑" });
  });
});
