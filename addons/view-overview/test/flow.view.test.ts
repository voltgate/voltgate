import type { SiteLive } from "@voltgate/sdk/schema";
import { describe, expect, it } from "vitest";
import { directionOf, type FlowDiagram } from "../src/flow.js";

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
    { id: "pumpe", type: "consumer", name: "Pumpe", parent: "netz", power: 0, quality: "stale" },
    { id: "tief", type: "consumer", name: "Tief", parent: "auto", power: 50, quality: "good" },
  ],
};

async function render(live: SiteLive): Promise<FlowDiagram> {
  const el = document.createElement("view-overview-flow") as FlowDiagram;
  el.live = live;
  el.locale = "de";
  document.body.append(el);
  await el.updateComplete;
  return el;
}

describe("Energiefluss", () => {
  it("zeigt Pfeilrichtungen aus dem Snapshot von site.live", async () => {
    const el = await render(LIVE);
    const directions = Object.fromEntries(
      [...el.shadowRoot!.querySelectorAll<SVGGElement>("g[data-direction]")].map((g) => [
        g.dataset.node,
        g.dataset.direction,
      ]),
    );
    // Einspeisung, PV liefert, Batterie lädt, Auto verbraucht, Pumpe steht; nur erste Ebene
    expect(directions).toEqual({ netz: "out", pv: "in", akku: "out", auto: "out", pumpe: "none" });
    expect(el.shadowRoot!.querySelectorAll("polygon.arrow")).toHaveLength(4);
    const text = el.shadowRoot!.textContent ?? "";
    expect(text).toContain("5,8 kW");
    expect(text).toContain("900 W");
    expect(text).toContain("view-overview.soc");
  });

  it("bestimmt die Richtung nach Knotentyp und Vorzeichen", () => {
    expect(directionOf({ type: "grid", power: 300 })).toBe("in");
    expect(directionOf({ type: "storage", power: 800 })).toBe("in");
    expect(directionOf({ type: "consumer", power: 800 })).toBe("out");
    expect(directionOf({ type: "producer", power: 0.4 })).toBe("none");
    expect(directionOf({ type: "grid", power: null })).toBe("none");
  });
});
