import type { Asset, ConsumerStatus, SiteLive } from "@voltgate/sdk/schema";
import { describe, expect, it } from "vitest";
import {
  controlledRows,
  favoriteRows,
  firstName,
  fitRows,
  runningDevices,
} from "../src/favorites-model.js";
import { rowCapacity } from "../src/fit.js";

const asset = (id: string, fn: Asset["function"] = "consumer") =>
  ({
    ...{ id, name: id, function: fn, device: id, icon: null, room: null, circuit: null },
    ...{ switchable: true, capability: null, settings: {} },
  }) as Asset;
const consumer = (id: string, priority: number, kind = "switch") =>
  ({ id, name: id, kind, priority, mode: "smart", power: 0, reason: null }) as ConsumerStatus;
const live = (powers: Record<string, number>): SiteLive => ({
  ts: 0,
  home: null,
  nodes: Object.entries(powers).map(([id, power]) => ({
    ...{ id, type: "consumer" as const, name: id, parent: "netz", power },
    quality: "good" as const,
  })),
});

const ASSETS = [
  asset("wallbox"),
  asset("heizstab"),
  asset("trockner"),
  asset("speicher", "storage"),
  asset("tarif", "service"),
  asset("spueler"),
];
const CONSUMERS = [
  consumer("wallbox", 1, "charger"),
  consumer("heizstab", 2),
  consumer("trockner", 3),
];

describe("favoriteRows", () => {
  it("in der Reihenfolge des Setzens, ohne Dienste und entfernte Geräte, mit Live-Daten", () => {
    const sources = { consumers: CONSUMERS, live: live({ trockner: 640 }) };
    const rows = favoriteRows(ASSETS, ["trockner", "tarif", "weg", "speicher"], sources);
    expect(rows.map((row) => row.asset.id)).toEqual(["trockner", "speicher"]);
    expect(rows[0]?.consumer?.priority).toBe(3);
    expect(rows[0]?.node?.power).toBe(640);
    expect(rows[1]?.consumer).toBeUndefined();
  });

  it("ohne Favoriten: geregelte Verbraucher nach Priorität, auch bevor die Geräte geladen sind", () => {
    const sources = { consumers: [...CONSUMERS].reverse(), live: undefined };
    expect(controlledRows([], sources).map((row) => row.asset.id)).toEqual([
      "wallbox",
      "heizstab",
      "trockner",
    ]);
    expect(controlledRows(ASSETS, sources)[0]?.asset.function).toBe("consumer");
  });
});

describe("runningDevices", () => {
  it("laufende Verbraucher ab 1 W, die oben nicht stehen, nach Leistung", () => {
    const running = runningDevices(
      ASSETS,
      ["wallbox"],
      live({ spueler: 520, trockner: 0.5, heizstab: 2000, wallbox: 3700, speicher: 900 }),
    );
    expect(running.map((each) => each.id)).toEqual(["heizstab", "spueler"]);
  });
});

describe("fitRows", () => {
  const top = ["wallbox", "heizstab"];
  const active = ["trockner", "spueler", "pumpe", "lampe"];

  it("passt alles, stehen alle als Zeile und „Außerdem an“ bleibt leer", () => {
    expect(fitRows(top, active, 6)).toEqual({ top, active, others: [], hiddenTop: 0 });
  });

  it("sonst steht der Rest der aktiven in „Außerdem an“, ohne einen Platz zu belegen", () => {
    expect(fitRows(top, active, 5)).toEqual({
      ...{ top, active: ["trockner", "spueler", "pumpe"] },
      ...{ others: ["lampe"], hiddenTop: 0 },
    });
    expect(fitRows(top, active, 2)).toEqual({
      ...{ top, active: [] },
      ...{ others: active, hiddenTop: 0 },
    });
  });

  it("zu viele Favoriten: die übrigen fehlen und zählen als `hiddenTop`", () => {
    const many = ["a", "b", "c", "d", "e"];
    expect(fitRows(many, ["x"], 4)).toEqual({
      ...{ top: ["a", "b", "c", "d"], active: [] },
      ...{ others: ["x"], hiddenTop: 1 },
    });
    expect(fitRows(many, [], 4).hiddenTop).toBe(1);
  });
});

describe("rowCapacity", () => {
  // 28 px „Außerdem an“, je Zeile 52 px
  const FIVE = 28 + 5 * 52;

  it("ohne Messung fünf Zeilen, sonst was neben „Außerdem an“ passt, mindestens drei", () => {
    expect(rowCapacity(undefined, 0)).toBe(5);
    expect(rowCapacity(FIVE, 0)).toBe(5);
    expect(rowCapacity(FIVE - 1, 0)).toBe(4);
    expect(rowCapacity(80, 0)).toBe(3);
  });

  it("Hinweis und Fehler über der Liste brauchen je 24 px", () => {
    expect(rowCapacity(FIVE, 1)).toBe(4);
    expect(rowCapacity(FIVE + 24, 1)).toBe(5);
    expect(rowCapacity(FIVE + 24, 2)).toBe(4);
  });

  it("Touch-Bedienung mit höheren Zeilen: vier in der Mindesthöhe der Karte", () => {
    expect(rowCapacity(FIVE, 0, 60)).toBe(4);
  });
});

describe("firstName", () => {
  it("erstes Wort, sonst der ganze Name", () => {
    expect(firstName("Jonas Keller")).toBe("Jonas");
    expect(firstName("  Lea  ")).toBe("Lea");
    expect(firstName("")).toBe("");
  });
});
