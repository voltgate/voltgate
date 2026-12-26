import type { SiteNode } from "@voltgate/sdk/schema";
import { describe, expect, it } from "vitest";
import {
  capOf,
  consumerLoad,
  headroomsOf,
  limitLoads,
  limitPath,
  loadOf,
} from "../../src/control/circuits.js";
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
        ...{ currents: [14.2, 12, 13.5], estimated: false, limiting: false },
      },
      {
        ...{ node: "garage", maxCurrent: 16, maxPower: null, w: 7360, a: 32 },
        ...{ currents: null, estimated: false, limiting: true },
      },
      {
        ...{ node: "keller", maxCurrent: null, maxPower: 3000, w: 2300, a: 10 },
        ...{ currents: null, estimated: false, limiting: false },
      },
    ]);
  });

  it("Knoten ohne Grenze fehlen; ohne Werte ist die Last 0", () => {
    const loads = limitLoads(NODES, image({}), []);
    expect(loads.map((load) => load.node)).toEqual(["netz", "garage", "keller"]);
    expect(loads.every((load) => load.w === 0 && load.a === 0 && !load.limiting)).toBe(true);
  });
});

/** Abbild mit Qualität: `<knoten>` → Werte `<capability>/<key>` */
function rawImage(values: Record<string, Record<string, Reading>>): ProcessImage {
  const nodes = new Map<string, NodeReadings>();
  for (const [id, readings] of Object.entries(values))
    nodes.set(id, new Map(Object.entries(readings)));
  return { ts: 100_000, nodes };
}

const good = (value: unknown): Reading => ({ value, quality: "good", ts: 100_000 });
const stale = (value: unknown): Reading => ({ value, quality: "stale", ts: 10_000 });
const metered = (node: SiteNode): SiteNode => ({ ...node, capability: "meter.power@1" });

/** Netz (35 A) → Unterverteilung „uv“ mit Zähler (16 A) → Kreis „bad“ ohne Zähler (10 A) → Steckdose */
const TREE = [
  metered(node("netz", "grid", null, { maxCurrent: 35 }, "zaehler")),
  metered(node("uv", "circuit", "netz", { maxCurrent: 16 }, "uv-zaehler")),
  node("bad", "circuit", "uv", { maxCurrent: 10 }),
  metered(node("heizer", "consumer", "bad", {}, "plug")),
  node("wallbox", "consumer", "netz", {}, "wb"),
];
const byId = (id: string) => TREE.find((each) => each.id === id)!;

describe("limitLoads: Phasen ohne eigenen Zähler", () => {
  const nodes = [
    node("netz", "grid", null, { maxCurrent: 25 }, "zaehler"),
    node("carport", "circuit", "netz", { maxCurrent: 16 }),
    node("goe", "consumer", "carport", {}, "goe"),
    node("bike", "consumer", "carport", {}, "plug"),
  ];
  const currentsOfNode = (img: ProcessImage, id: string) => {
    const load = limitLoads(nodes, img, []).find((each) => each.node === id);
    return { currents: load?.currents, estimated: load?.estimated };
  };

  it("summiert Phasenwerte der Geräte, Strom ohne Phase auf der höchsten Phase", () => {
    const img = image({ goe: { power: 7000, currents: [10, 9.5, 10.2] }, bike: { power: 230 } });
    expect(currentsOfNode(img, "carport")).toEqual({ currents: [10, 9.5, 11.2], estimated: true });
  });

  it("Wallbox ohne Phasenwerte: ihr Strom auf allen drei Phasen, einphasig ohne bekannte Phase", () => {
    const charger = (phases: number) =>
      rawImage({
        goe: {
          "charger@1/current": good(16),
          "charger@1/enabled": good(true),
          "charger.phases@1/phases": good(phases),
        },
      });
    expect(currentsOfNode(charger(3), "carport")).toEqual({
      currents: [16, 16, 16],
      estimated: true,
    });
    expect(currentsOfNode(charger(1), "carport")).toEqual({ currents: null, estimated: false });
  });

  it("ohne ein Gerät mit Phasenwerten bzw. mit eigenem Zähler ohne Phasen nichts abgeleitet", () => {
    const img = image({ zaehler: { power: 9000 }, netz: { power: 9000 }, bike: { power: 230 } });
    expect(currentsOfNode(img, "carport")).toEqual({ currents: null, estimated: false });
    const phased = image({ netz: { power: 9000 }, goe: { power: 7000, currents: [10, 10, 10] } });
    expect(currentsOfNode(phased, "netz")).toEqual({ currents: null, estimated: false });
  });
});

describe("headroomsOf und loadOf mit Qualität", () => {
  it("gemessener Knoten nutzt seinen Zähler, Kreis ohne Zähler die Summe der Kinder", () => {
    const img = rawImage({
      netz: { "meter.power@1/power": good(2300) },
      uv: { "meter.power@1/power": good(2300) },
      heizer: { "meter.power@1/power": good(1150) },
    });
    expect(loadOf(byId("uv"), TREE, img)).toEqual({ w: 2300, a: 10 });
    expect(loadOf(byId("bad"), TREE, img)).toEqual({ w: 1150, a: 5 });
    const rooms = headroomsOf(TREE, img, new Map());
    expect(rooms.get("netz")).toMatchObject({ a: 25 });
    expect(rooms.get("netz")?.unmeasured).toBeUndefined();
    expect(capOf(limitPath(TREE, "heizer"), rooms)).toEqual({
      ...{ w: Infinity, a: 5, node: "bad" },
      measured: { w: Infinity, a: 5, node: "bad" },
      unmeasured: null,
    });
  });

  it("ein Kind mit Qualität `stale` macht den Kreis ohne Zähler „ohne Messung“", () => {
    const img = rawImage({
      netz: { "meter.power@1/power": good(6900) },
      uv: { "meter.power@1/power": good(2300) },
      heizer: { "meter.power@1/power": stale(1150) },
    });
    expect(loadOf(byId("bad"), TREE, img)).toEqual({ w: 1150, a: 5, unmeasured: true });
    const rooms = headroomsOf(TREE, img, new Map());
    expect(rooms.get("bad")?.unmeasured).toBe(true);
    expect(rooms.get("uv")?.unmeasured).toBeUndefined();
  });

  it("ein Zähler ohne Wert ist „ohne Messung“", () => {
    const img = rawImage({ netz: { "meter.power@1/power": good(0) } });
    expect(loadOf(byId("uv"), TREE, img)).toEqual({ w: 0, a: 0, unmeasured: true });
    expect(headroomsOf(TREE, img, new Map()).get("uv")?.unmeasured).toBe(true);
  });

  it("Wallbox ohne Leistungsmessung: Strom × Phasen, solange freigegeben", () => {
    const img = rawImage({
      wallbox: {
        "charger@1/current": good(10),
        "charger@1/enabled": good(true),
        "charger.phases@1/phases": good(1),
      },
    });
    expect(loadOf(byId("wallbox"), TREE, img)).toEqual({ w: 2300, a: 10 });
    expect(consumerLoad(byId("wallbox"), img)).toEqual({ w: 2300, a: 10 });
  });

  it("`reclaimed` zählt einen Wert, der nicht `good` ist, mit der Schätzung, sonst als 0", () => {
    const img = rawImage({ heizer: { "meter.power@1/power": stale(2300) } });
    expect(consumerLoad(byId("heizer"), img)).toEqual({ w: 0, a: 0 });
    expect(consumerLoad(byId("heizer"), img, { w: 1150, a: 5 })).toEqual({ w: 1150, a: 5 });
    const fresh = rawImage({ heizer: { "meter.power@1/power": good(2300) } });
    expect(consumerLoad(byId("heizer"), fresh)).toEqual({ w: 2300, a: 10 });
  });

  it("`unmeasured` kommt von jedem Knoten auf dem Pfad, auch wenn er nicht der engste ist", () => {
    const img = rawImage({
      netz: { "meter.power@1/power": good(2300) },
      uv: { "meter.power@1/power": stale(0) },
      heizer: { "meter.power@1/power": good(0) },
    });
    const cap = capOf(limitPath(TREE, "heizer"), headroomsOf(TREE, img, new Map()));
    expect(cap.node).toBe("bad");
    expect(cap.unmeasured).toBe("uv");
    expect(cap.measured).toEqual({ w: Infinity, a: 10, node: "bad" });
  });

  it("`measured` lässt den engsten Kreis aus, wenn er keine gültige Messung hat", () => {
    const img = rawImage({
      netz: { "meter.power@1/power": good(2300) },
      uv: { "meter.power@1/power": good(0) },
      heizer: { "meter.power@1/power": stale(2070) },
    });
    const cap = capOf(limitPath(TREE, "heizer"), headroomsOf(TREE, img, new Map()));
    expect(cap).toMatchObject({ a: 1, node: "bad", unmeasured: "bad" });
    expect(cap.measured).toEqual({ w: Infinity, a: 16, node: "uv" });
  });
});

describe("Schätzung laufender Verbraucher ohne gültige Messung", () => {
  /** Netz (35 A) → „uv“ mit Zähler (16 A) → „bad“ ohne Zähler (10 A) → Schalter ohne Zähler */
  const nodes = TREE.map((each) =>
    each.id === "heizer" ? { ...each, capability: "switch@1" } : each,
  );
  const estimate = new Map([["heizer", { w: 1840, a: 8 }]]);
  const img = rawImage({
    netz: { "meter.power@1/power": good(6900) },
    uv: { "meter.power@1/power": good(2530) },
    heizer: { "switch@1/on": good(true) },
  });

  it("zählt im Kreis ohne Zähler als Last, der Zähler darüber geht vor", () => {
    const bad = nodes.find((each) => each.id === "bad")!;
    expect(loadOf(bad, nodes, img)).toEqual({ w: 0, a: 0 });
    expect(loadOf(bad, nodes, img, estimate)).toEqual({ w: 1840, a: 8 });
    expect(loadOf(byId("uv"), nodes, img, estimate)).toEqual({ w: 2530, a: 11 });
    const loads = limitLoads(nodes, img, [], estimate);
    expect(loads.find((each) => each.node === "bad")).toMatchObject({ w: 1840, a: 8 });
  });

  it("als Last und Abzug heben sie sich auf: der Spielraum enthält den Verbraucher nicht", () => {
    const rooms = headroomsOf(nodes, img, estimate, estimate);
    expect(rooms.get("bad")?.a).toBe(10);
    expect(rooms.get("uv")?.a).toBe(13); // 16 − 11 + 8
  });

  it("ein Messwert ohne `good` zählt mit der Schätzung, der Kreis bleibt „ohne Messung“", () => {
    const lost = rawImage({ heizer: { "meter.power@1/power": stale(500) } });
    expect(loadOf(byId("bad"), TREE, lost, estimate)).toEqual({ w: 1840, a: 8, unmeasured: true });
  });
});

describe("Netzanschluss ohne Phasenströme", () => {
  /** Strom am Netzanschluss bei `w` W Netzbezug und einer Wallbox mit `phases` Phasen */
  function gridAmps(w: number, box: Record<string, Reading>, currents?: number[]) {
    const img = rawImage({
      netz: {
        "meter.power@1/power": good(w),
        ...(currents && { "meter.power@1/currents": good(currents) }),
      },
      wallbox: { "charger@1/current": good(16), "charger@1/enabled": good(true), ...box },
    });
    return loadOf(byId("netz"), TREE, img).a;
  }
  const power = (w: number) => ({ "meter.power@1/power": good(w) });
  const onePhase = { "charger.phases@1/phases": good(1) };

  it("Wallbox auf drei Phasen, alles Übrige auf einer", () => {
    expect(gridAmps(11_040, power(11_040))).toBeCloseTo(16);
    expect(gridAmps(14_040, power(11_040))).toBeCloseTo(29, 1);
    expect(gridAmps(3680, { ...power(3680), ...onePhase })).toBeCloseTo(16);
  });

  it("Wallbox ohne gültige Leistung zählt mit ihrem Strom, solange sie freigegeben ist", () => {
    expect(gridAmps(14_040, {})).toBeCloseTo(29, 1);
    expect(gridAmps(14_040, { "meter.power@1/power": stale(500) })).toBeCloseTo(29, 1);
    expect(gridAmps(2300, { "charger@1/enabled": good(false) })).toBeCloseTo(10);
  });

  it("PV deckt einen Teil der Wallbox; bei Einspeisung 0 A", () => {
    expect(gridAmps(5000, power(11_040))).toBeCloseTo(7.2, 1);
    expect(gridAmps(-3000, power(11_040))).toBe(0);
  });

  it("mit Phasenströmen bleibt die höchste Phase maßgeblich", () => {
    expect(gridAmps(14_040, power(11_040), [20, 18, 22])).toBe(22);
  });
});
