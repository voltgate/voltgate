// Summen aus `site.live` mit der schlechtesten Qualität ihrer Teile
import { describe, expect, it } from "vitest";
import { liveConsumption, liveHome, liveSoc, liveTotal } from "../src/live-totals.js";
import type { LiveNode } from "../src/schema/site.js";

type Extra = Partial<Pick<LiveNode, "quality" | "soc">>;

const node = (
  type: LiveNode["type"],
  power: number | null,
  extra: Extra = {},
  id = `${type}-1`,
): LiveNode => ({
  ...{ id, type, name: id, parent: type === "grid" ? null : "grid-1", power },
  ...{ quality: power === null ? null : ("good" as const), ...extra },
});

describe("liveTotal", () => {
  it("summiert die Knoten einer Art; ohne Knoten null", () => {
    const nodes = [node("producer", 4000), node("producer", 2700, {}, "carport")];
    expect(liveTotal(nodes, "producer")).toEqual({ value: 6700, quality: "good" });
    expect(liveTotal(nodes, "storage")).toBeNull();
    expect(liveTotal([], "grid")).toBeNull();
  });

  it("nennt die schlechteste Qualität: error vor stale vor good", () => {
    const good = node("storage", 100);
    const stale = node("storage", 200, { quality: "stale" }, "b");
    const error = node("storage", 300, { quality: "error" }, "c");
    expect(liveTotal([good, stale], "storage")).toEqual({ value: 300, quality: "stale" });
    expect(liveTotal([error, stale, good], "storage")).toEqual({ value: 600, quality: "error" });
  });

  it("hat ein Teil noch keinen Wert, gibt es keine Summe", () => {
    const nodes = [node("producer", 4000), node("producer", null, {}, "carport")];
    expect(liveTotal(nodes, "producer")).toBeNull();
  });

  it.each(["stale", "error"] as const)("PV unter 50 W zählt bei %s als 0 W mit good", (quality) => {
    expect(liveTotal([node("producer", 49, { quality })], "producer")).toEqual({
      ...{ value: 0, quality: "good" },
    });
    expect(liveTotal([node("producer", -3, { quality })], "producer")).toEqual({
      ...{ value: 0, quality: "good" },
    });
    expect(liveTotal([node("producer", 50, { quality })], "producer")).toEqual({
      ...{ value: 50, quality },
    });
  });

  it("die Ausnahme gilt nur ohne guten Wert und nur für PV", () => {
    expect(liveTotal([node("producer", 49)], "producer")).toEqual({ value: 49, quality: "good" });
    expect(liveTotal([node("storage", 49, { quality: "stale" })], "storage")).toEqual({
      ...{ value: 49, quality: "stale" },
    });
  });
});

describe("liveConsumption", () => {
  it("Bilanz aus Netz, PV und Batterie; Verbraucher zählen nicht", () => {
    const nodes = [
      ...[node("grid", -500), node("producer", 5800), node("storage", -1200)],
      node("consumer", 3200),
    ];
    expect(liveConsumption(nodes)).toEqual({ value: 4100, quality: "good" });
  });

  it("ohne PV und ohne Batterie zählen sie 0", () => {
    expect(liveConsumption([node("grid", 800)])).toEqual({ value: 800, quality: "good" });
  });

  it("ohne Netzknoten oder ohne Zähler am Netz null", () => {
    expect(liveConsumption([])).toBeNull();
    expect(liveConsumption([node("producer", 3000)])).toBeNull();
    expect(liveConsumption([node("grid", null), node("producer", 3000)])).toBeNull();
  });

  it("eine unvollständige Art ergibt null, eine veraltete ihre Qualität", () => {
    expect(liveConsumption([node("grid", 100), node("storage", null)])).toBeNull();
    const nodes = [node("grid", 100), node("producer", 3000, { quality: "stale" })];
    expect(liveConsumption(nodes)).toEqual({ value: 3100, quality: "stale" });
  });
});

describe("liveSoc", () => {
  it("Mittelwert der Speicher mit Ladestand; ohne Ladestand null", () => {
    const nodes = [
      node("storage", 0, { soc: 40 }),
      node("storage", 0, { soc: 80 }, "b"),
      node("storage", 0, { soc: null }, "c"),
    ];
    expect(liveSoc(nodes)).toEqual({ value: 60, quality: "good" });
    expect(liveSoc([node("storage", 0)])).toBeNull();
    expect(liveSoc([])).toBeNull();
  });

  it("folgt der Qualität der Leistung; ohne Leistung error", () => {
    const stale = node("storage", 0, { soc: 40, quality: "stale" });
    expect(liveSoc([stale, node("storage", 0, { soc: 80 }, "b")])?.quality).toBe("stale");
    expect(liveSoc([node("storage", null, { soc: 55 })])).toEqual({ value: 55, quality: "error" });
  });
});

describe("liveHome", () => {
  const plant = [node("grid", -500), node("producer", 4000), node("storage", -1200)];

  it("zieht Verbraucher mit gutem Wert ab", () => {
    expect(liveHome([...plant, node("consumer", 1800)])).toBe(500);
  });

  it("ein Verbraucher ohne guten Wert gehört zum Haus", () => {
    const plug = node("consumer", 1800, { quality: "stale" });
    expect(liveHome([...plant, plug, node("consumer", null, {}, "neu")])).toBe(2300);
  });

  it("null ohne gute Bilanz und ohne Netzknoten", () => {
    expect(liveHome([])).toBeNull();
    expect(liveHome([node("producer", 4000)])).toBeNull();
    expect(liveHome([node("grid", 200, { quality: "stale" })])).toBeNull();
    expect(liveHome([node("grid", 200), node("storage", 0, { quality: "error" })])).toBeNull();
  });

  it("PV nachts offline zählt 0 W", () => {
    expect(liveHome([node("grid", 200), node("producer", 12, { quality: "error" })])).toBe(200);
  });
});
