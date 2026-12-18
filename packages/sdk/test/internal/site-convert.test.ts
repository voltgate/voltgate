import { describe, expect, it } from "vitest";
import { convertSite } from "../../src/internal/index.js";
import type { SiteNode } from "../../src/schema/index.js";

function node(
  id: string,
  type: SiteNode["type"],
  parent: string | null,
  extra: Partial<SiteNode> = {},
): SiteNode {
  return { id, type, name: id.toUpperCase(), parent, settings: {}, ...extra };
}

const meter = (device: string) => ({ device, capability: "meter.power@1" });

/** Baum wie im Ist-Stand des Plans */
const TREE: SiteNode[] = [
  node("netz", "grid", null, { ...meter("pulse"), settings: { maxCurrent: 35, maxPower: 24000 } }),
  node("pv", "producer", "netz", meter("ess")),
  node("speicher", "storage", "netz", {
    ...{ device: "ess", capability: "battery@1" },
    settings: { priorityUntilSoc: 40 },
  }),
  node("keller", "circuit", "netz", { ...meter("3em"), settings: { maxCurrent: 25 } }),
  node("wallbox", "consumer", "keller", { device: "wb", capability: "charger@1" }),
  node("truhe", "consumer", "keller", meter("plug")),
];

const DEVICES = new Set(["pulse", "ess", "3em", "wb", "plug"]);

describe("convertSite", () => {
  it("wandelt den Baum in Geräte, Kreise und Netzgrenzen", () => {
    const result = convertSite(TREE, DEVICES);
    expect(result.grid).toEqual({ maxCurrent: 35, maxPower: 24000 });
    expect(result.dropped).toEqual([]);
    expect(result.circuits).toEqual([
      {
        ...{ id: "keller", name: "KELLER", parent: null, maxCurrent: 25, maxPower: null },
        ...{ meter: "keller-meter", sort: 3 },
      },
    ]);
    const assets = result.assets.map((a) => [a.id, a.device, a.function, a.circuit, a.switchable]);
    expect(assets).toEqual([
      ["netz", "pulse", "grid", null, false],
      ["pv", "ess", "producer", null, false],
      ["speicher", "ess", "storage", null, true],
      ["keller-meter", "3em", "measurement", null, false],
      ["wallbox", "wb", "consumer", "keller", true],
      ["truhe", "plug", "consumer", "keller", false],
    ]);
    expect(result.assets.find((a) => a.id === "speicher")?.settings).toEqual({
      priorityUntilSoc: 40,
    });
    expect(result.assets.map((a) => a.sort)).toEqual([0, 1, 2, 3, 4, 5]);
  });

  it("Netz ohne Gerät: nur Grenzen; Kreis ohne Zähler", () => {
    const result = convertSite(
      [
        node("netz", "grid", null, { settings: { maxPower: 11000 } }),
        node("garage", "circuit", "netz", { settings: { maxCurrent: 16 } }),
        node("wb", "consumer", "garage", { device: "wb", capability: "switch@1" }),
      ],
      new Set(["wb"]),
    );
    expect(result.grid).toEqual({ maxPower: 11000 });
    expect(result.circuits[0]).toMatchObject({ id: "garage", meter: null, maxCurrent: 16 });
    expect(result.assets.map((a) => [a.id, a.circuit, a.switchable])).toEqual([
      ["wb", "garage", true],
    ]);
  });

  it("Messpunkt mit Kindern wird Kreis ohne Grenzen samt Zähler, ohne Kinder Messpunkt", () => {
    const result = convertSite(
      [
        node("netz", "grid", null, meter("grid")),
        node("ug", "measurement", "netz", meter("ug")),
        node("sub", "measurement", "ug", meter("sub")),
        node("herd", "consumer", "sub", { device: "herd", capability: "switch@1" }),
        node("allein", "measurement", "netz", meter("allein")),
      ],
      new Set(["grid", "ug", "sub", "herd", "allein"]),
    );
    expect(result.circuits.map((c) => [c.id, c.parent, c.meter, c.maxCurrent])).toEqual([
      ["ug", null, "ug-meter", null],
      ["sub", "ug", "sub-meter", null],
    ]);
    expect(result.assets.map((a) => [a.id, a.function, a.circuit])).toEqual([
      ["netz", "grid", null],
      ["ug-meter", "measurement", null],
      ["sub-meter", "measurement", null],
      ["herd", "consumer", "sub"],
      ["allein", "measurement", null],
    ]);
  });

  it("verwirft Knoten ohne Gerät und mit unbekanntem Gerät", () => {
    const result = convertSite(
      [
        node("netz", "grid", null, meter("weg")),
        node("leer", "consumer", "netz"),
        node("alt", "consumer", "netz", { device: "weg", capability: "switch@1" }),
        node("kreis", "circuit", "netz", { ...meter("weg"), settings: { maxCurrent: 10 } }),
        node("pv", "producer", "kreis", meter("pv")),
      ],
      new Set(["pv"]),
    );
    expect(result.dropped).toEqual([
      { node: "leer", type: "consumer", reason: "no-device" },
      { node: "alt", type: "consumer", reason: "unknown-device" },
    ]);
    // Netz und Kreis mit unbekanntem Gerät behalten Grenzen bzw. Kreis, aber ohne Gerät
    expect(result.circuits[0]).toMatchObject({ id: "kreis", meter: null, maxCurrent: 10 });
    expect(result.assets.map((a) => [a.id, a.circuit])).toEqual([["pv", "kreis"]]);
  });

  it("vergibt eindeutige und kurze Kennungen für Zähler", () => {
    const long = "k".repeat(63);
    const result = convertSite(
      [
        node("netz", "grid", null),
        node("a", "circuit", "netz", meter("a")),
        node("a-meter", "consumer", "a", meter("x")),
        node(long, "circuit", "netz", meter("b")),
      ],
      new Set(["a", "x", "b"]),
    );
    const meters = result.circuits.map((c) => c.meter);
    expect(meters[0]).toBe("a-meter-2");
    expect(meters[1]).toHaveLength(63);
    expect(meters[1]?.endsWith("-meter")).toBe(true);
  });

  it("Speicher sind immer schaltbar, Verbraucher nach Capability, Erzeuger nie", () => {
    const result = convertSite(
      [
        node("netz", "grid", null),
        node("bat", "storage", "netz", { device: "bat", capability: "battery@1" }),
        node("sw", "consumer", "netz", { device: "sw", capability: "switch@1" }),
        node("m", "consumer", "netz", meter("m")),
        node("pv", "producer", "netz", meter("pv")),
      ],
      new Set(["bat", "sw", "m", "pv"]),
    );
    expect(result.assets.map((a) => [a.id, a.switchable])).toEqual([
      ["bat", true],
      ["sw", true],
      ["m", false],
      ["pv", false],
    ]);
  });
});
