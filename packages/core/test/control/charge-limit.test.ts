import type { SiteNode } from "@voltgate/sdk/schema";
import { describe, expect, it } from "vitest";
import {
  chargingStorages,
  headroomsWithoutCharge,
  overloadedBy,
  startsWithoutRoom,
} from "../../src/control/charge-limit.js";
import { headroomsOf } from "../../src/control/circuits.js";
import type { NodeReadings, ProcessImage, Reading } from "../../src/control/process-image.js";
import { node } from "./plant.js";

const METER = { capability: "meter.power@1" };
const grid = (settings = {}) => node("netz", "grid", null, { ...METER, device: "z", settings });
const storage = (id = "akku", phases?: "1" | "3", parent = "netz") =>
  node(id, "storage", parent, {
    ...{ device: id, capability: "battery@1", settings: phases ? { phases } : {} },
  });

const good = (value: unknown): Reading => ({ value, quality: "good", ts: 1000 });

/** Abbild: Zahl = Leistung am Zähler, sonst Werte `<capability>/<key>` */
function image(values: Record<string, number | Record<string, Reading>>): ProcessImage {
  const nodes = new Map<string, NodeReadings>();
  for (const [id, value] of Object.entries(values)) {
    const readings = typeof value === "number" ? { "meter.power@1/power": good(value) } : value;
    nodes.set(id, new Map(Object.entries(readings)));
  }
  return { ts: 1000, nodes };
}

const battery = (power: number, mode = "charge") => ({
  "battery@1/power": good(power),
  "battery.control@1/mode": good(mode),
});

describe("chargingStorages", () => {
  const nodes = [grid(), storage()];

  it("nur im Modus charge, mit Ladeleistung und gültigen Werten", () => {
    expect(chargingStorages(nodes, image({ akku: battery(-4000) }))).toEqual(
      new Map([["akku", 4000]]),
    );
    const stale = { ...battery(-4000), "battery@1/power": { ...good(-4000), quality: "stale" } };
    for (const each of [battery(-4000, "normal"), battery(-50), battery(800), stale])
      expect(chargingStorages(nodes, image({ akku: each as never })).size).toBe(0);
  });
});

describe("overloadedBy", () => {
  const over = (nodes: SiteNode[], values: Parameters<typeof image>[0]) =>
    overloadedBy(["akku"], nodes, image(values)).get("akku");

  it("nach Strom (dreiphasiger Speicher) und nach Leistung", () => {
    const amps = [grid({ maxCurrent: 25 }), storage("akku", "3")];
    expect(over(amps, { netz: 8818, akku: battery(-4000) })).toBe("netz");
    expect(over(amps, { netz: 6024, akku: battery(-4000) })).toBeUndefined();
    const watts = [grid({ maxPower: 8000 }), storage()];
    expect(over(watts, { netz: 8001, akku: battery(-4000) })).toBe("netz");
    expect(over(watts, { netz: 8000, akku: battery(-4000) })).toBeUndefined();
  });

  it("ein Kreis ohne Zähler und eine ungültige Messung zählen nicht", () => {
    const circuit = node("keller", "circuit", "netz", { settings: { maxPower: 1000 } });
    const nodes = [grid(), circuit, storage("akku", "3", "keller")];
    expect(over(nodes, { netz: 9000, akku: battery(-4000) })).toBeUndefined();
    const stale = { "meter.power@1/power": { ...good(9000), quality: "stale" as const } };
    const limited = [grid({ maxPower: 5000 }), storage()];
    expect(over(limited, { netz: stale, akku: battery(-4000) })).toBeUndefined();
  });

  it("nennt den ersten überlasteten Knoten auf dem Pfad", () => {
    const meter = { ...METER, device: "uv", settings: { maxPower: 3000 } };
    const nodes = [
      grid({ maxPower: 5000 }),
      node("keller", "circuit", "netz", meter),
      storage("akku", "3", "keller"),
    ];
    expect(over(nodes, { netz: 9000, keller: 4500, akku: battery(-4000) })).toBe("keller");
  });
});

describe("headroomsWithoutCharge", () => {
  /** Spielraum am Netz ohne das Netzladen von 4 kW */
  function room(netz: number | Record<string, Reading>, phases: "1" | "3", extra = {}) {
    const limits = { maxCurrent: 25, maxPower: 10_000 };
    const nodes = [grid(limits), node("pv", "producer", "netz"), storage("akku", phases)];
    const img = image({ netz, pv: 0, akku: battery(-4000), ...extra });
    const shifts = new Map([["akku", { delta: -4000, power: 0 }]]);
    const real = headroomsOf(nodes, img, new Map());
    return headroomsWithoutCharge(real, shifts, nodes, img).get("netz");
  }

  it("mit einer und mit drei Phasen bleibt das Haus auf einer Phase", () => {
    for (const phases of ["1", "3"] as const) {
      const left = room(8818, phases);
      expect(left?.w).toBeCloseTo(10_000 - 4818);
      expect(left?.a).toBeCloseTo(25 - 4818 / 230);
    }
  });

  it("mit gemessenen Strömen fällt der Anteil je Phase weg", () => {
    const meter = {
      "meter.power@1/power": good(8818),
      "meter.power@1/currents": good([20, 14, 8]),
    };
    expect(room(meter, "3")?.a).toBeCloseTo(25 - 20 + 4000 / 690);
    expect(room(meter, "1")?.a).toBeCloseTo(25 - 20 + 4000 / 230);
  });

  it("PV-Überschuss lädt den Speicher weiter und ist kein Spielraum", () => {
    expect(room(1500, "3", { pv: 3000 })).toMatchObject({ w: 10_000, a: 25 });
  });

  it("ohne gültige Messung des Knotens ändert sich nichts", () => {
    const stale = { "meter.power@1/power": { ...good(8818), quality: "stale" as const } };
    expect(room(stale, "3")?.w).toBeCloseTo(10_000 - 8818);
  });
});

describe("startsWithoutRoom", () => {
  const starts = (...ids: string[]) => ids.map((id) => ({ id, powerW: 4000 }));
  const nodes = [grid({ maxPower: 5000 }), storage(), storage("zweiter")];
  const blocked = (values: Parameters<typeof image>[0], ids = ["akku"], all = nodes) => {
    const img = image(values);
    return [...startsWithoutRoom(starts(...ids), headroomsOf(all, img, new Map()), all, img)];
  };

  it("passt genau bzw. um 1 W nicht", () => {
    expect(blocked({ netz: 1000, akku: battery(0, "normal") })).toEqual([]);
    expect(blocked({ netz: 1001, akku: battery(0, "normal") })).toEqual([["akku", "netz"]]);
  });

  it("eine Entladung fällt weg, PV-Laden zählt schon", () => {
    expect(blocked({ netz: 0, akku: battery(1000, "normal") })).toEqual([]);
    expect(blocked({ netz: 1, akku: battery(1000, "normal") })).toEqual([["akku", "netz"]]);
    expect(blocked({ netz: 2000, akku: battery(-3000, "normal") })).toEqual([]);
  });

  it("nach Strom: dreiphasig passt, was einphasig nicht passt", () => {
    const plant = (phases: "1" | "3") => [grid({ maxCurrent: 16 }), storage("akku", phases)];
    const values = { netz: 1000, akku: battery(0, "normal") };
    expect(blocked(values, ["akku"], plant("3"))).toEqual([]);
    expect(blocked(values, ["akku"], plant("1"))).toEqual([["akku", "netz"]]);
  });

  it("von zwei Speichern passt nur der erste", () => {
    const values = { netz: 500, akku: battery(0, "normal"), zweiter: battery(0, "normal") };
    expect(blocked(values, ["akku", "zweiter"])).toEqual([["zweiter", "netz"]]);
  });

  it("ohne gültige Messung des Netzes oder des Speichers kein Beginn, ohne Grenze immer", () => {
    expect(blocked({ akku: battery(0, "normal") })).toEqual([["akku", "netz"]]);
    expect(blocked({ netz: 0 })).toEqual([["akku", "netz"]]);
    expect(blocked({}, ["akku"], [grid(), storage()])).toEqual([]);
  });
});
