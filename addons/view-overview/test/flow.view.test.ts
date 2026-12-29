import type { ConsumerStatus, SiteLive } from "@voltgate/sdk/schema";
import { describe, expect, it } from "vitest";
import "../src/flow.js";
import type { FlowDiagram } from "../src/flow.js";
import { batterySegments, flowDevices, flowNodes } from "../src/flow-model.js";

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

async function render(live: SiteLive, interactive = false): Promise<FlowDiagram> {
  const el = document.createElement("view-overview-flow") as FlowDiagram;
  el.live = live;
  el.t = t;
  el.locale = "de";
  el.interactive = interactive;
  el.consumers = [consumer("auto", "smart")];
  document.body.append(el);
  await el.updateComplete;
  return el;
}

function consumer(id: string, mode: ConsumerStatus["mode"]): ConsumerStatus {
  return { id, name: id, kind: "switch", mode } as ConsumerStatus;
}

function consumerNode(id: string, power: number): SiteLive["nodes"][number] {
  return { id, type: "consumer", name: id, parent: "netz", power, quality: "good" };
}

function powers(el: FlowDiagram) {
  return Object.fromEntries(
    [...el.shadowRoot!.querySelectorAll<SVGGElement>("g[data-node]")].map((g) => [
      g.dataset.node,
      g.dataset.power,
    ]),
  );
}

function arrows(el: FlowDiagram) {
  return Object.fromEntries(
    [...el.shadowRoot!.querySelectorAll("path[data-arrow]")].map((path) => [
      path.getAttribute("data-arrow"),
      path.getAttribute("transform"),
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
    expect(text).toContain("500 W");
    expect(text).toContain("view-overview.flow.export");
    expect(text).toContain("view-overview.flow.charging");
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

  it("Pfeilspitzen zeigen die Flussrichtung: PV zur Mitte, Einspeisung zum Netz, Laden zur Batterie", async () => {
    const el = await render(LIVE);
    expect(arrows(el)).toEqual({
      pv: "translate(235 93) rotate(90)",
      grid: "translate(165 118) rotate(180)",
      battery: "translate(235 144) rotate(90)",
    });
  });

  it("Pfeile: Bezug zur Mitte, Entladen zur Mitte, Ruhe ohne Pfeil", () => {
    const live: SiteLive = {
      ts: 0,
      home: null,
      nodes: [
        { id: "n", type: "grid", name: "N", parent: null, power: 0.4, quality: "good" },
        { id: "b", type: "storage", name: "B", parent: "n", power: 700, quality: "good" },
        { id: "p", type: "producer", name: "P", parent: "n", power: 0, quality: "good" },
      ],
    };
    const result = Object.fromEntries(flowNodes(live).map((node) => [node.id, node.arrow]));
    expect(result).toEqual({ pv: null, grid: null, consumption: null, battery: -90 });
    const importing = { ...live, nodes: [{ ...live.nodes[0], power: 300 }] };
    expect(flowNodes(importing).find((node) => node.id === "grid")?.arrow).toBe(0);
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
    expect(el.shadowRoot!.textContent).toContain("view-overview.flow.import");
  });

  it("veraltete Werte sind gedämpft, darunter „veraltet“, am Netz hinter der Richtung", async () => {
    const outage = (...ids: string[]): SiteLive => ({
      ...LIVE,
      nodes: LIVE.nodes.map((node) =>
        ids.includes(node.id) ? { ...node, quality: "stale" as const } : node,
      ),
    });
    const subs = (el: FlowDiagram) =>
      [...el.shadowRoot!.querySelectorAll(".sub")].map((text) => text.textContent);
    const pv = await render(outage("pv"));
    // PV und Verbrauch; das Netz behält nur die Richtung
    expect(pv.shadowRoot!.querySelectorAll(".value.outdated")).toHaveLength(2);
    expect(subs(pv)).toEqual([
      ...["view-overview.stale", "view-overview.flow.export", "view-overview.stale"],
    ]);
    const grid = await render(outage("netz"));
    expect(subs(grid)[0]).toBe("view-overview.flow.export · view-overview.stale");
    expect((await render(LIVE)).shadowRoot!.querySelector(".outdated")).toBeNull();
  });

  it("die Sonne glüht nur, solange PV erzeugt", async () => {
    const el = await render(LIVE);
    expect(el.shadowRoot!.querySelector(".wrap")!.classList.contains("pv-on")).toBe(true);
    const dark = await render({
      ...LIVE,
      nodes: LIVE.nodes.map((node) => (node.id === "pv" ? { ...node, power: 0 } : node)),
    });
    expect(dark.shadowRoot!.querySelector(".wrap")!.classList.contains("pv-on")).toBe(false);
  });

  it("Batterie: Segmente nach Ladestand, beim Laden füllt sich das nächste, beim Entladen leert sich das oberste", async () => {
    expect(batterySegments(0, "idle")).toEqual(["off", "off", "off", "off"]);
    expect(batterySegments(100, "idle")).toEqual(["on", "on", "on", "on"]);
    expect(batterySegments(64, "charging")).toEqual(["on", "on", "on", "filling"]);
    expect(batterySegments(41, "discharging")).toEqual(["on", "draining", "off", "off"]);
    expect(batterySegments(null, "charging")).toEqual(["filling", "off", "off", "off"]);
    const el = await render(LIVE);
    const segments = [...el.shadowRoot!.querySelectorAll("[data-segment]")];
    expect(segments.map((rect) => rect.getAttribute("data-segment"))).toEqual([
      "on",
      "on",
      "on",
      "filling",
    ]);
  });
});

describe("Energiefluss: Fokus auf Verbrauch", () => {
  it("aktive Geräte: die drei größten der ersten Ebene, der Rest als „Haus“", () => {
    const live: SiteLive = {
      ...LIVE,
      nodes: [
        ...LIVE.nodes,
        consumerNode("pumpe", 84),
        consumerNode("drucker", 2),
        consumerNode("fön", 500),
        consumerNode("aus", 0.5),
      ],
    };
    const devices = flowDevices(live, [consumer("auto", "smart"), consumer("pumpe", "on")]);
    expect(devices.shown.map((device) => [device.id, device.mode])).toEqual([
      ["auto", "smart"],
      ["fön", null],
      ["pumpe", "on"],
    ]);
    expect(devices.count).toBe(4);
    expect(devices.hidden).toBe(1);
    // 4100 − 3200 − 500 − 84; der Drucker steckt im Rest
    expect(devices.rest).toBe(316);
  });

  it("ein veralteter Verbraucher zählt nicht als aktives Gerät", () => {
    const stale = { ...consumerNode("fön", 500), quality: "stale" as const };
    const devices = flowDevices({ ...LIVE, nodes: [...LIVE.nodes, stale] }, []);
    expect(devices.shown.map((device) => device.id)).toEqual(["auto"]);
    expect(devices.rest).toBe(900);
  });

  it("ohne Fokus kein Knopf und keine Zahl (Telefon)", async () => {
    const el = await render(LIVE);
    expect(el.shadowRoot!.querySelector("button")).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-testid=flow-count]")).toBeNull();
    expect(el.shadowRoot!.querySelector(".devices")).toBeNull();
  });

  it("Klick auf den Ring blendet die Geräte ein und wieder aus", async () => {
    const el = await render(LIVE, true);
    const root = el.shadowRoot!;
    expect(root.querySelector("[data-testid=flow-count]")!.textContent).toBe("1");
    const button = root.querySelector<HTMLButtonElement>("[data-testid=flow-focus]")!;
    expect(button.getAttribute("aria-expanded")).toBe("false");
    expect(button.getAttribute("aria-label")).toBe("view-overview.flow.showDevices");
    button.click();
    await el.updateComplete;
    expect(root.querySelector(".wrap")!.classList.contains("focus")).toBe(true);
    expect(button.getAttribute("aria-expanded")).toBe("true");
    const rows = [...root.querySelectorAll("[data-device]")].map((g) => g.textContent ?? "");
    expect(rows[0]).toContain("Auto");
    expect(rows[0]).toContain("core.control.mode.smart");
    expect(rows[1]).toContain("view-overview.flow.rest");
    expect(rows[1]).toContain("900 W");
    expect(root.querySelector("svg")!.getAttribute("aria-label")).toContain("Auto 3,2 kW");
    button.click();
    await el.updateComplete;
    expect(root.querySelector(".wrap")!.classList.contains("focus")).toBe(false);
  });

  it("schließt den Fokus, wenn die Ansicht schmal wird", async () => {
    const el = await render(LIVE, true);
    el.shadowRoot!.querySelector<HTMLButtonElement>("[data-testid=flow-focus]")!.click();
    await el.updateComplete;
    el.interactive = false;
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector(".wrap")!.classList.contains("focus")).toBe(false);
  });
});
