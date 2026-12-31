import type { Quality, SiteNode } from "@voltgate/sdk/schema";
import { describe, expect, it } from "vitest";
import type { Hold } from "../../src/control/battery-hold.js";
import { REFILL_GAP_SOC, trackRefills } from "../../src/control/battery-reserve.js";
import type { ProcessImage, Reading } from "../../src/control/process-image.js";

const NOW = 1_000_000;

interface Values {
  soc?: number | [number, Quality];
  reserveSoc?: number | [number, Quality];
  /** `false` = ohne `battery.control@1` */
  control?: boolean;
}

const storage = (id: string, settings: Record<string, unknown> = {}): SiteNode => ({
  ...{ id, type: "storage", name: id, parent: "netz", device: `${id}-gerät` },
  ...{ capability: "battery@1", settings: { keepReserve: true, ...settings } },
});

function image(storages: Record<string, Values>): ProcessImage {
  const nodes = new Map<string, Map<string, Reading>>();
  for (const [id, { soc, reserveSoc, control = true }] of Object.entries(storages)) {
    const readings = new Map<string, Reading>();
    const add = (key: string, value: number | [number, Quality] | undefined) => {
      if (value === undefined) return;
      const [number, quality] = Array.isArray(value) ? value : [value, "good" as const];
      readings.set(`battery@1/${key}`, { value: number, quality, ts: NOW });
    };
    add("soc", soc);
    add("reserveSoc", reserveSoc);
    if (control)
      readings.set("battery.control@1/mode", { value: "normal", quality: "good", ts: NOW });
    nodes.set(id, readings);
  }
  return { ts: NOW, nodes };
}

const hold = (expired: boolean) =>
  new Map<string, Hold>([["speicher", { consumer: "wallbox", after: null, expired }]]);

/** Ein Zyklus mit einem Speicher (gemeldete Grenze 10 %) */
function track(
  active: Set<string>,
  values: Values,
  settings: Record<string, unknown> = {},
  holds: ReadonlyMap<string, Hold> = new Map(),
) {
  const img = image({ speicher: { reserveSoc: 10, ...values } });
  return trackRefills(active, [storage("speicher", settings)], img, holds).get("speicher");
}

describe("trackRefills: Start und Ende", () => {
  it("beginnt genau 2 Prozentpunkte unter der Reserve, nicht darüber", () => {
    expect(REFILL_GAP_SOC).toBe(2);
    const active = new Set<string>();
    expect(track(active, { soc: 8.1 })).toBeUndefined();
    expect(active.size).toBe(0);
    expect(track(active, { soc: 8 })).toEqual({ soc: 8, reserve: 10 });
    expect([...active]).toEqual(["speicher"]);
  });

  it("läuft bis zur Reserve weiter und beginnt darunter nicht sofort neu", () => {
    const active = new Set<string>();
    track(active, { soc: 7 });
    expect(track(active, { soc: 9.9 })).toEqual({ soc: 9.9, reserve: 10 });
    expect(track(active, { soc: 10 })).toBeUndefined();
    expect(active.size).toBe(0);
    expect(track(active, { soc: 9 })).toBeUndefined();
    expect(track(active, { soc: 8 })).toBeDefined();
  });

  it("Reserve 0: lädt nie nach", () => {
    expect(track(new Set(), { soc: 0, reserveSoc: 0 })).toBeUndefined();
  });
});

describe("trackRefills: Voraussetzungen", () => {
  it("nur mit eingeschalteter Option; Ausschalten beendet das Nachladen", () => {
    for (const keepReserve of [undefined, false, "true"]) {
      const active = new Set(["speicher"]);
      expect(track(active, { soc: 5 }, { keepReserve })).toBeUndefined();
      expect(active.size).toBe(0);
    }
  });

  it.each<[string, Values]>([
    ["ohne Ladestand", {}],
    ["Ladestand veraltet", { soc: [5, "stale"] }],
    ["ohne gemeldete Grenze", { soc: 5, reserveSoc: undefined }],
    ["gemeldete Grenze veraltet", { soc: 5, reserveSoc: [10, "stale"] }],
    ["ohne battery.control@1", { soc: 5, control: false }],
  ])("%s: kein Nachladen, ein laufendes endet", (_name, values) => {
    const active = new Set(["speicher"]);
    expect(track(active, values, { reserveSoc: 10 })).toBeUndefined();
    expect(active.size).toBe(0);
  });

  it("Ziel ist das Kleinere aus Feld und gemeldeter Grenze", () => {
    expect(track(new Set(), { soc: 5 }, { reserveSoc: 30 })).toEqual({ soc: 5, reserve: 10 });
    expect(track(new Set(), { soc: 5 }, { reserveSoc: 8 })).toEqual({ soc: 5, reserve: 8 });
    expect(track(new Set(), { soc: 7 }, { reserveSoc: 8 })).toBeUndefined();
  });

  it("laufendes Halten beendet das Nachladen, abgelaufenes nicht", () => {
    const active = new Set(["speicher"]);
    expect(track(active, { soc: 9 }, {}, hold(true))).toBeDefined();
    expect(track(active, { soc: 9 }, {}, hold(false))).toBeUndefined();
    expect(active.size).toBe(0);
    // Danach gilt wieder die Startschwelle
    expect(track(active, { soc: 9 })).toBeUndefined();
  });

  it("entfernte Speicher fallen heraus, andere Knoten zählen nicht", () => {
    const active = new Set(["weg"]);
    const consumer: SiteNode = { ...storage("speicher"), type: "consumer" };
    const img = image({ speicher: { soc: 5, reserveSoc: 10 } });
    expect(trackRefills(active, [consumer], img, new Map())).toEqual(new Map());
    expect(active.size).toBe(0);
  });
});
