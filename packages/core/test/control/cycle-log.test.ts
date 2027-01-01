import type { Reason } from "@voltgate/sdk/schema";
import { createTestLogger } from "@voltgate/sdk/testing";
import { describe, expect, it } from "vitest";
import { CycleLog, FULL_STATE_MS, reasonFields } from "../../src/control/cycle-log.js";
import type { NewEntry } from "../../src/control/decision-log.js";
import type { ProcessImage, Reading } from "../../src/control/process-image.js";
import { node } from "./plant.js";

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

const NODES = [
  node("netz", "grid", null),
  node("pv", "producer", "netz"),
  node("ess", "storage", "netz"),
  node("zweiter", "storage", "netz"),
];

type Values = Record<string, Record<string, unknown>>;

const VALUES: Values = {
  netz: { "meter.power@1/power": 1335.2 },
  pv: { "meter.power@1/power": 3182 },
  ess: { "battery@1/power": -3993, "battery.control@1/mode": "charge" },
  zweiter: { "battery@1/power": 0, "battery.control@1/mode": "normal" },
};

function image(values: Values): ProcessImage {
  const readings = (each: Record<string, unknown>) =>
    new Map(
      Object.entries(each).map(([key, value]): [string, Reading] => [
        key,
        { value, quality: "good", ts: 0 },
      ]),
    );
  return {
    ts: 0,
    nodes: new Map(Object.entries(values).map(([id, each]) => [id, readings(each)])),
  };
}

/** Log über mehrere Zyklen; `write` liefert nur die Zeilen dieses Zyklus ohne den Level */
function setup() {
  const { logger, lines } = createTestLogger();
  const log = new CycleLog(logger);
  const write = (change: Partial<NewEntry> = {}, pause: Reason | null = null, values = VALUES) => {
    const from = lines.length;
    log.write({ ...entry, ...change }, pause, image(values), NODES);
    return lines.slice(from).map((line) => line.replace("level=debug msg=", ""));
  };
  return { log, write };
}

const [directive] = entry.directives;
const [wallbox, plug] = entry.decisions;
const [ess] = entry.batteries;

describe("CycleLog", () => {
  it("erster Zyklus: voller Stand mit Eingangswerten, Verbrauch und Speichermodi", () => {
    expect(setup().write()).toEqual([
      "cycle cycle=8123 grid=-2350 pv=4100 battery=-800 soc=62 priorityUntilSoc=80 consumption=524 storage.ess=charge storage.zweiter=normal gridReserve=100 available=2250 dryRun=true full=true",
      "directive cycle=8123 addon=strategy-tariff strategy=tariff target=boiler kind=force-on until=2026-12-30T10:15:00.000Z reason=strategy-tariff.reason.cheap reason.price=12.5",
      "decision cycle=8123 consumer=wallbox action=on value=10 phases=1 changed=false reason=core.reason.surplus",
      "decision cycle=8123 consumer=plug-1 action=off changed=false reason=core.reason.insufficientSurplus reason.need=1380",
      '"battery decision" cycle=8123 storage=ess mode=normal changed=false reason=core.reason.batteryNormal',
    ]);
  });

  it("gleicher Zyklus: nur die Zeile cycle, auch wenn sich nur Zahlen der Begründung ändern", () => {
    const { write } = setup();
    write();
    const [line, ...others] = write({
      cycle: 8124,
      directives: [
        {
          ...directive,
          until: UNTIL + 10_000,
          reason: { key: "strategy-tariff.reason.cheap", params: { price: 13 } },
        },
      ],
      decisions: [
        wallbox,
        { ...plug, reason: { key: "core.reason.insufficientSurplus", params: { need: 1200 } } },
      ],
    });
    expect(line).toMatch(/^cycle cycle=8124 .*dryRun=true$/);
    expect(others).toEqual([]);
  });

  it("Wert, Modus, Schlüssel oder Uhrzeit der Begründung geändert: je eine Zeile", () => {
    const { write } = setup();
    write();
    expect(write({ decisions: [{ ...wallbox, value: 12 }, plug] }).slice(1)).toEqual([
      expect.stringContaining("consumer=wallbox action=on value=12"),
    ]);
    const at = (time: string): NewEntry["batteries"] => [
      { ...ess, mode: "hold", reason: { key: "x.hold", params: { time, seconds: 1 } } },
    ];
    const decisions = [{ ...wallbox, value: 12 }, plug];
    expect(write({ decisions, batteries: at("17:00") }).slice(1)).toHaveLength(1);
    expect(write({ decisions, batteries: at("17:00") }).slice(1)).toEqual([]);
    expect(write({ decisions, batteries: at("18:00") }).slice(1)).toEqual([
      expect.stringContaining(
        "storage=ess mode=hold changed=false reason=x.hold reason.time=18:00",
      ),
    ]);
  });

  it("changed=true steht immer da", () => {
    const { write } = setup();
    const batteries = [{ ...ess, changed: true }];
    write({ batteries });
    expect(write({ batteries }).slice(1)).toEqual([expect.stringContaining("changed=true")]);
  });

  it("weggefallene Vorgabe, Verbraucher und Speicher", () => {
    const { write } = setup();
    write();
    const less = { cycle: 8124, directives: [], decisions: [wallbox], batteries: [] };
    expect(write(less).slice(1)).toEqual([
      '"directive ended" cycle=8124 addon=strategy-tariff strategy=tariff target=boiler',
      '"decision ended" cycle=8124 consumer=plug-1',
      '"battery decision ended" cycle=8124 storage=ess',
    ]);
    expect(write(less).slice(1)).toEqual([]);
  });

  it("voller Stand alle 15 min und nach reset", () => {
    const { log, write } = setup();
    write();
    expect(write({ ts: FULL_STATE_MS - 1 })).toHaveLength(1);
    const full = write({ ts: FULL_STATE_MS });
    expect(full).toHaveLength(5);
    expect(full[0]).toContain("full=true");
    expect(write({ ts: FULL_STATE_MS + 10_000 })).toHaveLength(1);
    log.reset();
    expect(write({ ts: FULL_STATE_MS + 20_000 })).toHaveLength(5);
  });

  it("fehlende Werte ohne Feld, Pause mit Parametern", () => {
    const empty: Partial<NewEntry> = {
      inputs: { grid: null, pv: null, battery: null, reserve: 0, available: null },
      ...{ directives: [], decisions: [], batteries: [] },
    };
    const pause = { key: "core.reason.gridStale", params: { device: "Zähler", age: 45 } };
    const values = { ...VALUES, pv: {}, zweiter: {} };
    expect(setup().write(empty, pause, values)).toEqual([
      "cycle cycle=8123 storage.ess=charge gridReserve=0 dryRun=true pause=core.reason.gridStale pause.device=Zähler pause.age=45 full=true",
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
