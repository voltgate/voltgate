import type { Asset, ConsumerStatus, SiteLive } from "@voltgate/sdk/schema";
import { describe, expect, it } from "vitest";
import {
  controlledRows,
  favoriteRows,
  firstName,
  myDevices,
  otherDevices,
} from "../src/favorites-model.js";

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

describe("myDevices", () => {
  it("nur schaltbare, eigene Favoriten zuerst, dann nach Priorität", () => {
    const granted = new Set(["trockner", "heizstab", "wallbox", "speicher"]);
    const mine = myDevices(ASSETS, (id) => granted.has(id), ["speicher", "trockner"], CONSUMERS);
    expect(mine.map((each) => each.id)).toEqual(["speicher", "trockner", "wallbox", "heizstab"]);
  });
});

describe("otherDevices", () => {
  it("Favoriten ohne Freigabe, dann laufende Verbraucher ab 1 W, ohne Doppelte", () => {
    const granted = new Set(["wallbox"]);
    const others = otherDevices(
      ASSETS,
      (id) => granted.has(id),
      ["heizstab", "wallbox", "tarif"],
      live({ spueler: 520, trockner: 0.5, heizstab: 2000, wallbox: 3700, speicher: 900 }),
    );
    expect(others.map((each) => each.id)).toEqual(["heizstab", "spueler"]);
  });
});

describe("firstName", () => {
  it("erstes Wort, sonst der ganze Name", () => {
    expect(firstName("Jonas Keller")).toBe("Jonas");
    expect(firstName("  Lea  ")).toBe("Lea");
    expect(firstName("")).toBe("");
  });
});
