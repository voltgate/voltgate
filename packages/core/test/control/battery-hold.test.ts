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
import type { RunState } from "../../src/control/consumer-running.js";

const NOW = 1_000_000;
/** Laufzustände: alle genannten laufen, dazu abgelaufene */
const runs = (running: string[] = [], expired: string[] = []) =>
  new Map<string, RunState>([
    ...running.map((id) => [id, "running"] as const),
    ...expired.map((id) => [id, "expired"] as const),
  ]);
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
    const running = runs(["heizstab", "wallbox"]);
    trackHolds(last, [SPEICHER], running, NOW);
    expect(holdOf(SPEICHER, last, running, NOW)).toEqual({
      consumer: "wallbox",
      after: null,
      expired: false,
    });
    expect(last.get("speicher")).toEqual({ consumer: "wallbox", at: NOW });
  });

  it("Nachlauf bis 60 s nach dem letzten Lauf, danach nicht mehr", () => {
    const last = new Map<string, LastRunning>();
    trackHolds(last, [SPEICHER], runs(["heizstab"]), NOW);
    trackHolds(last, [SPEICHER], runs(), NOW + 10_000);
    expect(holdOf(SPEICHER, last, runs(), NOW + 59_000)).toEqual({
      consumer: "heizstab",
      after: 59,
      expired: false,
    });
    expect(holdOf(SPEICHER, last, runs(), NOW + HOLD_AFTER_MS)).toBeNull();
  });

  it("ein laufender Verbraucher geht vor dem Nachlauf", () => {
    const last = new Map([["speicher", { consumer: "heizstab", at: NOW - 10_000 }]]);
    expect(holdOf(SPEICHER, last, runs(["wallbox"]), NOW)).toEqual({
      consumer: "wallbox",
      after: null,
      expired: false,
    });
  });

  it("abgelaufen erst, wenn keiner mehr läuft und der Nachlauf vorbei ist", () => {
    const last = new Map<string, LastRunning>();
    const both = runs(["wallbox"], ["heizstab"]);
    trackHolds(last, [SPEICHER], both, NOW);
    expect(holdOf(SPEICHER, last, both, NOW)).toMatchObject({
      consumer: "wallbox",
      expired: false,
    });
    const expired = runs([], ["heizstab"]);
    trackHolds(last, [SPEICHER], expired, NOW + 30_000);
    expect(holdOf(SPEICHER, last, expired, NOW + 30_000)).toMatchObject({
      consumer: "wallbox",
      after: 30,
      expired: false,
    });
    expect(holdOf(SPEICHER, last, expired, NOW + HOLD_AFTER_MS)).toEqual({
      consumer: "heizstab",
      after: null,
      expired: true,
    });
  });

  it("Speicher ohne Liste fallen heraus", () => {
    const last = new Map([["weg", { consumer: "wallbox", at: NOW }]]);
    trackHolds(last, [SPEICHER], runs(), NOW);
    expect([...last.keys()]).toEqual([]);
  });

  it("fremde laufende Verbraucher halten nicht", () => {
    const last = new Map<string, LastRunning>();
    trackHolds(last, [SPEICHER], runs(["steckdose"]), NOW);
    expect(holdsOf([SPEICHER], last, runs(["steckdose"]), NOW)).toEqual(new Map());
  });
});
