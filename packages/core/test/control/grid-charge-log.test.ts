import type { BatteryDecision, Quality, Reason, SiteNode } from "@voltgate/sdk/schema";
import { beforeEach, describe, expect, it } from "vitest";
import type { LastModeChange } from "../../src/control/battery.js";
import { GridChargeLog } from "../../src/control/grid-charge-log.js";
import type { NodeReadings, Reading } from "../../src/control/process-image.js";
import { createLogger } from "../../src/logger.js";
import { node } from "./plant.js";

const storage = (id: string) =>
  node(id, "storage", "netz", { device: id, capability: "battery@1" });
const MINUTE = 60_000;

interface Battery {
  mode: string;
  power: number;
  soc?: number;
  quality?: Quality;
}

let now: number;
let lines: string[];
let log: GridChargeLog;
let nodes: SiteNode[];
let grid: number;
let batteries: Record<string, Battery>;
let decisions: BatteryDecision[];
let pause: Reason | null;
let lastSent: Map<string, LastModeChange>;

beforeEach(() => {
  now = 0;
  lines = [];
  const add = (line: string) => void lines.push(line.slice(line.indexOf("msg=")));
  log = new GridChargeLog(
    createLogger({ level: "info", now: () => 0, sink: { out: add, err: add } }),
  );
  nodes = [node("netz", "grid", null), storage("akku")];
  grid = 4000;
  batteries = { akku: { mode: "charge", power: -4000, soc: 18.4 } };
  decisions = [];
  pause = null;
  lastSent = new Map();
});

const decide = (mode: BatteryDecision["mode"], key: string, params?: Reason["params"]) =>
  void (decisions = [
    { storage: "akku", mode, changed: false, reason: { key, ...(params && { params }) } },
  ]);

/** Ein Zyklus, danach vergeht `ms` */
function cycle(ms = MINUTE) {
  const image = new Map<string, NodeReadings>();
  const reading = (value: unknown, quality: Quality = "good"): Reading => ({
    ...{ value, quality, ts: now },
  });
  image.set("netz", new Map([["meter.power@1/power", reading(grid)]]));
  for (const [id, { mode, power, soc = 50, quality }] of Object.entries(batteries))
    image.set(
      id,
      new Map([
        ["battery.control@1/mode", reading(mode, quality)],
        ["battery@1/power", reading(power, quality)],
        ["battery@1/soc", reading(soc, quality)],
      ]),
    );
  log.update({ nodes, image: { ts: now, nodes: image }, batteries: decisions, pause, lastSent });
  now += ms;
}

const run = (n: number) => Array.from({ length: n }).forEach(() => cycle());

describe("GridChargeLog", () => {
  it("nennt Grund mit Parametern, Ursache, Dauer und Energie aus Netz und PV", () => {
    decide("charge", "x.charge", { soc: 27, price: 14.9 });
    grid = 1000;
    run(15);
    decide("normal", "x.planned", { time: "17:00" });
    cycle();
    batteries.akku = { mode: "normal", power: 0, soc: 27.1 };
    cycle();
    expect(lines).toEqual([
      'msg="grid charging started" storage=akku soc=18.4 reason=x.charge reason.soc=27 reason.price=14.9',
      'msg="grid charging finished" storage=akku soc=27.1 cause=x.planned seconds=960 batteryWh=1067 gridWh=267 pvWh=800',
    ]);
  });

  it("Modus charge ohne Ladeleistung ist kein Netzladen", () => {
    batteries.akku = { mode: "charge", power: -20 };
    run(3);
    expect(lines).toEqual([]);
  });

  it("von außen gestartet und beendet", () => {
    cycle();
    batteries.akku.mode = "normal";
    cycle();
    expect(lines[0]).toContain("reason=external");
    expect(lines[1]).toMatch(/cause=external seconds=60 batteryWh=67 gridWh=67 pvWh=0$/);
  });

  it("Aufwecken nach einem gesendeten normal zählt 60 s lang nicht", () => {
    lastSent.set("akku", { mode: "normal", at: 0 });
    now = 30_000;
    cycle(20_000);
    cycle(20_000);
    expect(lines).toEqual([]);
    cycle();
    expect(lines).toHaveLength(1);
  });

  it("ohne Entscheidung: gesendetes normal, bei einer Pause deren Grund", () => {
    const end = () => {
      batteries.akku.mode = "normal";
      cycle();
      return lines.at(-1);
    };
    cycle();
    lastSent.set("akku", { mode: "normal", at: now });
    expect(end()).toContain("cause=core.reason.batteryNormal");
    lastSent.clear();
    batteries.akku.mode = "charge";
    cycle();
    pause = { key: "core.reason.gridStale" };
    expect(end()).toContain("cause=core.reason.gridStale");
  });

  it("nennt den ersten Grund fürs Ende, auch wenn das Gerät später folgt", () => {
    decide("charge", "x.charge");
    cycle();
    decide("normal", "core.reason.batteryChargeLimited");
    cycle();
    decide("normal", "core.reason.batteryNormal");
    batteries.akku.mode = "normal";
    cycle();
    expect(lines.at(-1)).toContain("cause=core.reason.batteryChargeLimited");
  });

  it("endet die Entscheidung im Zyklus der ersten Messung, steht trotzdem ihr Grund da", () => {
    batteries.akku.power = 0;
    decide("charge", "x.charge");
    cycle();
    batteries.akku.power = -4000;
    decide("normal", "core.reason.batteryChargeLimited");
    lastSent.set("akku", { mode: "normal", at: now });
    cycle();
    batteries.akku.mode = "normal";
    cycle();
    expect(lines[0]).toContain("reason=x.charge");
    expect(lines[1]).toContain("cause=core.reason.batteryChargeLimited");
  });

  it("bleibt ohne gültige Werte offen; diese Zeit und lange Lücken zählen nicht zur Energie", () => {
    cycle();
    batteries.akku.quality = "stale";
    run(5);
    batteries.akku.quality = "good";
    cycle(10 * MINUTE);
    batteries.akku.mode = "normal";
    cycle();
    expect(lines).toHaveLength(2);
    expect(lines[1]).toContain("seconds=960 batteryWh=67 gridWh=67 pvWh=0");
  });

  it("zwei Speicher teilen sich den Netzbezug nach ihrer Ladeleistung", () => {
    nodes.push(storage("zweiter"));
    batteries.zweiter = { mode: "charge", power: -2000 };
    grid = 3000;
    run(3);
    log.finish("shutdown");
    expect(lines.slice(2)).toEqual([
      expect.stringMatching(/storage=akku .*cause=shutdown seconds=120 batteryWh=133 gridWh=67/),
      expect.stringMatching(/storage=zweiter .*seconds=120 batteryWh=67 gridWh=33 pvWh=34/),
    ]);
    log.finish("shutdown");
    expect(lines).toHaveLength(4);
  });

  it("ein entfernter Speicher schließt seinen Lauf", () => {
    cycle();
    nodes = nodes.slice(0, 1);
    batteries = {};
    cycle();
    expect(lines.at(-1)).toContain("cause=external");
  });
});
