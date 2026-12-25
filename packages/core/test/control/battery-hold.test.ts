import type { SiteNode } from "@voltgate/sdk/schema";
import { describe, expect, it } from "vitest";
import {
  HOLD_AFTER_MS,
  holdOf,
  holdsOf,
  holdStorages,
  trackHolds,
  type LastRunning,
} from "../../src/control/battery-hold.js";

const NOW = 1_000_000;
const SPEICHER = { id: "speicher", holdWhile: ["wallbox", "heizstab"] };

describe("holdStorages", () => {
  it("nur Speicher mit nicht leerer Liste", () => {
    const node = (id: string, type: SiteNode["type"], settings: Record<string, unknown>) =>
      ({ id, type, name: id, parent: "netz", settings }) as SiteNode;
    const nodes = [
      node("speicher", "storage", { holdWhile: ["wallbox"] }),
      node("leer", "storage", { holdWhile: [] }),
      node("ohne", "storage", {}),
      node("wallbox", "consumer", { holdWhile: ["x"] }),
    ];
    expect(holdStorages(nodes)).toEqual([{ id: "speicher", holdWhile: ["wallbox"] }]);
  });
});

describe("trackHolds und holdOf", () => {
  it("hält, solange ein Verbraucher läuft; der erste laufende der Liste wird genannt", () => {
    const last = new Map<string, LastRunning>();
    const running = new Set(["heizstab", "wallbox"]);
    trackHolds(last, [SPEICHER], running, NOW);
    expect(holdOf(SPEICHER, last, running, NOW)).toEqual({ consumer: "wallbox", after: null });
    expect(last.get("speicher")).toEqual({ consumer: "wallbox", at: NOW });
  });

  it("Nachlauf bis 60 s nach dem letzten Lauf, danach nicht mehr", () => {
    const last = new Map<string, LastRunning>();
    trackHolds(last, [SPEICHER], new Set(["heizstab"]), NOW);
    trackHolds(last, [SPEICHER], new Set(), NOW + 10_000);
    expect(holdOf(SPEICHER, last, new Set(), NOW + 59_000)).toEqual({
      consumer: "heizstab",
      after: 59,
    });
    expect(holdOf(SPEICHER, last, new Set(), NOW + HOLD_AFTER_MS)).toBeNull();
  });

  it("ein laufender Verbraucher geht vor dem Nachlauf", () => {
    const last = new Map([["speicher", { consumer: "heizstab", at: NOW - 10_000 }]]);
    expect(holdOf(SPEICHER, last, new Set(["wallbox"]), NOW)).toEqual({
      consumer: "wallbox",
      after: null,
    });
  });

  it("Speicher ohne Liste fallen heraus", () => {
    const last = new Map([["weg", { consumer: "wallbox", at: NOW }]]);
    trackHolds(last, [SPEICHER], new Set(), NOW);
    expect([...last.keys()]).toEqual([]);
  });

  it("fremde laufende Verbraucher halten nicht", () => {
    const last = new Map<string, LastRunning>();
    trackHolds(last, [SPEICHER], new Set(["steckdose"]), NOW);
    expect(holdsOf([SPEICHER], last, new Set(["steckdose"]), NOW)).toEqual(new Map());
  });
});
