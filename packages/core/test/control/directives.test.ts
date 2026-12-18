import type { Directive, SiteNode } from "@voltgate/sdk/schema";
import { describe, expect, it } from "vitest";
import {
  arbitrate,
  checkDirective,
  type DirectiveCheck,
  type StrategyRef,
} from "../../src/control/directives.js";
import { buildImage } from "../../src/control/process-image.js";

const node = (id: string, type: SiteNode["type"], capability?: string): SiteNode => ({
  ...{ id, type, name: id, parent: type === "grid" ? null : "netz", settings: {} },
  ...(capability ? { device: `${id}-gerät`, capability } : {}),
});

const NODES = [
  node("netz", "grid", "meter.power@1"),
  node("heizstab", "consumer", "switch@1"),
  node("auto", "consumer", "charger@1"),
  node("haus", "consumer", "meter.power@1"),
  node("speicher", "storage", "battery@1"),
];

const NOW = 1_000_000;

function check(targets: string[], withControl = true): DirectiveCheck {
  const entries = (device: string, capability: string) =>
    withControl && device === "speicher-gerät" && capability === "battery.control@1"
      ? [{ device, capability, key: "mode", value: "normal", ts: NOW, quality: "good" as const }]
      : [];
  return {
    now: NOW,
    nodes: new Map(NODES.map((n) => [n.id, n])),
    image: buildImage(NODES, entries, NOW),
    targets: new Set(targets),
  };
}

const REF: StrategyRef = { addon: "strategy-tariff", id: "tariff", name: "x.name", priority: 1 };

const directive = (extra: Partial<Directive> = {}): Directive => ({
  target: "heizstab",
  kind: "force-on",
  until: NOW + 60_000,
  reason: { key: "strategy-tariff.reason.cheapSlot" },
  ...extra,
});

const problemOf = (raw: unknown, targets = ["heizstab", "auto", "haus", "speicher"]) => {
  const result = checkDirective(raw, REF, check(targets));
  return result.ok ? null : result.problem;
};

describe("checkDirective", () => {
  it("nimmt gültige Vorgaben an", () => {
    expect(problemOf(directive())).toBeNull();
    expect(problemOf(directive({ target: "auto", kind: "min-power", value: 4140 }))).toBeNull();
    expect(
      problemOf(directive({ target: "speicher", kind: "battery-mode", value: "hold" })),
    ).toBeNull();
  });

  it("verwirft Vorgaben mit falscher Form, abgelaufen oder für fremde Ziele", () => {
    expect(problemOf({ target: "heizstab" })).toMatch(/kind|until|reason/);
    expect(problemOf(directive({ until: NOW }))).toBe("until is not in the future");
    expect(problemOf(directive(), ["auto"])).toBe("heizstab is not a target");
    expect(problemOf(directive({ target: "fehlt" }), ["fehlt"])).toBe("node fehlt not found");
    expect(problemOf(directive({ reason: { key: "fremd.reason" } }))).toMatch(/strategy-tariff\./);
  });

  it("prüft die Art gegen die Capability des Ziels", () => {
    expect(problemOf(directive({ target: "haus" }))).toBe("force-on needs a switch or charger");
    expect(problemOf(directive({ kind: "min-power", value: 1000 }))).toBe(
      "min-power needs a charger",
    );
    expect(problemOf(directive({ target: "auto", kind: "min-power" }))).toMatch(/value must be/);
    expect(problemOf(directive({ value: 5 }))).toBe("force-on takes no value");
    expect(problemOf(directive({ kind: "battery-mode", value: "hold" }))).toMatch(/storage/);
    expect(problemOf(directive({ target: "speicher", kind: "battery-mode", value: 3 }))).toBe(
      "value must be a battery mode",
    );
    const noControl = checkDirective(
      directive({ target: "speicher", kind: "battery-mode", value: "hold" }),
      REF,
      check(["speicher"], false),
    );
    expect(noControl).toEqual({
      ok: false,
      problem: "battery-mode needs a storage with battery.control@1",
    });
  });

  it("verwirft Vorgaben an Verbraucher ohne „Schalten erlauben“ (Art `meter`)", () => {
    expect(checkDirective(directive({ target: "haus" }), REF, check(["haus"]))).toEqual({
      ok: false,
      problem: "force-on needs a switch or charger",
    });
  });
});

describe("arbitrate", () => {
  const high: StrategyRef = { addon: "a", id: "eins", name: "a.name", priority: 1 };
  const low: StrategyRef = { addon: "b", id: "zwei", name: "b.name", priority: 2 };

  it("die Strategie mit höherer Priorität gewinnt am gleichen Ziel", () => {
    const winners = arbitrate([
      { ref: low, directive: directive({ kind: "force-off" }) },
      { ref: high, directive: directive({ kind: "force-on" }) },
    ]);
    expect(winners).toEqual([
      expect.objectContaining({
        target: "heizstab",
        kind: "force-on",
        addon: "a",
        strategy: "eins",
      }),
    ]);
  });

  it("Speichermodus und Schalten eines anderen Ziels bestehen nebeneinander", () => {
    const winners = arbitrate([
      {
        ref: low,
        directive: directive({ target: "speicher", kind: "battery-mode", value: "hold" }),
      },
      { ref: high, directive: directive() },
      { ref: high, directive: directive({ kind: "force-off" }) },
    ]);
    expect(winners.map((d) => [d.target, d.kind])).toEqual([
      ["heizstab", "force-on"],
      ["speicher", "battery-mode"],
    ]);
  });
});
