import { createTestLogger } from "@voltgate/sdk/testing";
import { describe, expect, it } from "vitest";
import { logCycle, reasonFields } from "../../src/control/cycle-log.js";
import type { NewEntry } from "../../src/control/decision-log.js";

const UNTIL = Date.UTC(2026, 11, 30, 10, 15);

const entry: NewEntry = {
  ...{ cycle: 8123, ts: 0, dryRun: true },
  inputs: {
    ...{ grid: -2350, pv: 4100, reserve: 100, available: 2250 },
    battery: { power: -800, soc: 62, priorityUntilSoc: 80 },
  },
  directives: [
    {
      ...{ target: "boiler", kind: "force-on", until: UNTIL },
      ...{ addon: "strategy-tariff", strategy: "tariff", name: "strategy-tariff.name" },
      reason: { key: "strategy-tariff.reason.cheap", params: { price: 12.5 } },
    },
  ],
  decisions: [
    {
      ...{ consumer: "wallbox", action: "on", value: 10, phases: 1, changed: false },
      reason: { key: "core.reason.surplus" },
    },
    {
      ...{ consumer: "plug-1", action: "off", changed: false },
      reason: { key: "core.reason.insufficientSurplus", params: { need: 1380 } },
    },
  ],
  batteries: [
    {
      storage: "ess",
      mode: "normal",
      changed: false,
      reason: { key: "core.reason.batteryNormal" },
    },
  ],
};

describe("logCycle", () => {
  it("schreibt Eingangswerte, Vorgaben, Entscheidungen und Speicher in dieser Reihenfolge", () => {
    const { logger, lines } = createTestLogger();
    logCycle(logger, entry, null);
    expect(lines).toEqual([
      "level=debug msg=cycle cycle=8123 grid=-2350 pv=4100 battery=-800 soc=62 priorityUntilSoc=80 reserve=100 available=2250 dryRun=true",
      "level=debug msg=directive cycle=8123 addon=strategy-tariff strategy=tariff target=boiler kind=force-on until=2026-12-30T10:15:00.000Z reason=strategy-tariff.reason.cheap reason.price=12.5",
      "level=debug msg=decision cycle=8123 consumer=wallbox action=on value=10 phases=1 changed=false reason=core.reason.surplus",
      "level=debug msg=decision cycle=8123 consumer=plug-1 action=off changed=false reason=core.reason.insufficientSurplus reason.need=1380",
      'level=debug msg="battery decision" cycle=8123 storage=ess mode=normal changed=false reason=core.reason.batteryNormal',
    ]);
  });

  it("fehlende Werte ohne Feld, Pause mit Parametern", () => {
    const { logger, lines } = createTestLogger();
    const empty: NewEntry = {
      ...entry,
      inputs: { grid: null, pv: null, battery: null, reserve: 0, available: null },
      ...{ directives: [], decisions: [], batteries: [] },
    };
    const pause = { key: "core.reason.gridStale", params: { device: "Zähler", age: 45 } };
    logCycle(logger, empty, pause);
    expect(lines).toEqual([
      "level=debug msg=cycle cycle=8123 reserve=0 dryRun=true pause=core.reason.gridStale pause.device=Zähler pause.age=45",
    ]);
  });
});

describe("reasonFields", () => {
  it("Schlüssel und Parameter mit Präfix", () => {
    expect(reasonFields({ key: "k" })).toEqual({ reason: "k" });
    expect(reasonFields({ key: "k", params: { a: 1, b: "x" } }, "pause")).toEqual({
      ...{ pause: "k", "pause.a": 1, "pause.b": "x" },
    });
  });
});
