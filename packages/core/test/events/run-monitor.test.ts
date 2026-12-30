import type { ConsumerStatus, DatapointEntry, VoltgateEvent } from "@voltgate/sdk/schema";
import { FakeClock } from "@voltgate/sdk/testing";
import { describe, expect, it, vi } from "vitest";
import { openDatabase } from "../../src/db/database.js";
import { migrate } from "../../src/db/migrate.js";
import { VOLTGATE_MIGRATIONS } from "../../src/db/migrations/voltgate/index.js";
import { SettingsRepo } from "../../src/db/settings-repo.js";
import { EventBus } from "../../src/events/bus.js";
import { RunMonitor, RUNS_KEY, type RunMonitorDeps } from "../../src/events/run-monitor.js";
import { createLogger } from "../../src/logger.js";

const MINUTE = 60_000;
const STEP = 10_000;

type Values = Record<string, Record<string, unknown>>;

function consumer(patch: Partial<ConsumerStatus>): ConsumerStatus {
  return {
    ...{ id: "washer", name: "Waschmaschine", kind: "switch", device: "plug", priority: 1 },
    ...{ mode: "on", on: null, power: null, quality: "good", current: null, learnedPower: null },
    ...{ sessionEnergy: 0, reason: null, reachable: true, manual: null, circuits: [] },
    ...{ directive: null, threshold: null },
    ...patch,
  };
}

function setup(provides: string[], patch: Partial<ConsumerStatus> = {}) {
  const clock = new FakeClock(0);
  const lines: string[] = [];
  const sink = { out: (line: string) => void lines.push(line), err: () => undefined };
  const logger = createLogger({ level: "info", now: () => clock.now(), sink });
  const db = openDatabase(":memory:");
  migrate(db, VOLTGATE_MIGRATIONS);
  const settings = new SettingsRepo(db);
  const bus = new EventBus({ clock, logger });
  const events: VoltgateEvent[] = [];
  bus.on((event) => void events.push(event));
  const cycles = new Set<() => void>();
  const plant = {
    ...{ consumer: consumer(patch), dryRun: false, values: {} as Values },
    quality: "good" as DatapointEntry["quality"],
  };
  const entries = ({ capability = "" }: { capability?: string }): DatapointEntry[] =>
    Object.entries(plant.values[capability] ?? {}).map(([key, value]) => ({
      ...{ device: "plug", capability, key, value, ts: clock.now(), quality: plant.quality },
    }));
  const run = { threshold: 10, delay: 5 };
  const changed: string[] = [];
  const deps: RunMonitorDeps = {
    ...{ bus, clock, logger, settings },
    control: {
      consumers: () => ({ dryRun: plant.dryRun, consumers: [plant.consumer] }),
      onCycle: (listener) => (cycles.add(listener), () => void cycles.delete(listener)),
    },
    devices: { providesMap: () => new Map([["plug", provides]]), datapoints: { entries } },
    notifications: { runSettings: () => run, runChanged: (id) => void changed.push(id) },
  };
  const play = (minutes: number, values: Values) => {
    plant.values = values;
    for (let i = 0; i < (minutes * MINUTE) / STEP; i++) {
      cycles.forEach((cycle) => cycle());
      clock.advance(STEP);
    }
  };
  return { clock, settings, events, plant, deps, play, lines, run, changed };
}

const plug = (on: boolean, power: number): Values => ({
  "switch@1": { on },
  "meter.power@1": { power },
});

describe("RunMonitor", () => {
  it("meldet Beginn und Ende mit Text, Daten und Log", () => {
    const { deps, events, play, lines } = setup(["switch@1", "meter.power@1"]);
    const monitor = new RunMonitor(deps);
    monitor.start();
    play(125, plug(true, 432));
    expect(monitor.isRunning("washer")).toBe(true);
    play(6, plug(true, 2));
    expect(monitor.isRunning("washer")).toBe(false);
    expect(events.map((e) => [e.event, e.source, e.text])).toEqual([
      [
        "consumer.started",
        "core",
        { key: "core.event.consumerStarted", params: { consumer: "Waschmaschine" } },
      ],
      [
        "consumer.finished",
        "core",
        {
          key: "core.event.consumerFinished",
          params: { consumer: "Waschmaschine", energy: 0.9, duration: "2:05" },
        },
      ],
    ]);
    const base = { consumer: "washer", name: "Waschmaschine", start: 0 };
    expect(events[0]?.data).toEqual({ ...base, end: null, minutes: null, energy: null });
    expect(events[1]?.data).toEqual({
      ...base,
      end: 125 * MINUTE - STEP,
      minutes: 125,
      energy: 899,
    });
    expect(lines.join("\n")).toContain('msg="consumer run started" asset=washer');
    expect(lines.join("\n")).toContain(
      'msg="consumer run finished" asset=washer minutes=125 energyWh=899',
    );
    monitor.stop();
  });

  it("nennt ohne Messung nur die Dauer", () => {
    const { deps, events, play } = setup(["switch@1"]);
    const monitor = new RunMonitor(deps);
    monitor.start();
    play(30, { "switch@1": { on: true } });
    play(1, { "switch@1": { on: false } });
    expect(events[1]?.text).toEqual({
      key: "core.event.consumerFinishedNoEnergy",
      params: { consumer: "Waschmaschine", duration: "0:30" },
    });
    expect(events[1]?.data).toMatchObject({ minutes: 30, energy: null });
    monitor.stop();
  });

  it("pausiert nur, wenn voltgate im Modus Smart selbst abschaltet", () => {
    const run = (patch: Partial<ConsumerStatus>, dryRun = false) => {
      const { deps, events, play, plant } = setup(["switch@1"], patch);
      plant.dryRun = dryRun;
      const monitor = new RunMonitor(deps);
      monitor.start();
      play(5, { "switch@1": { on: true } });
      play(5, { "switch@1": { on: false } });
      monitor.stop();
      return events.map((e) => e.event);
    };
    const manual = { mode: "off", until: null, since: 0 } as unknown as ConsumerStatus["manual"];
    const both = ["consumer.started", "consumer.finished"];
    expect(run({ mode: "smart" })).toEqual(["consumer.started"]);
    expect(run({ mode: "smart", manual })).toEqual(both);
    expect(run({ mode: "off" })).toEqual(both);
    expect(run({ mode: "smart", kind: "meter" })).toEqual(both);
    // Im Schattenbetrieb schaltet voltgate nichts, das Ausschalten kam von Hand
    expect(run({ mode: "smart" }, true)).toEqual(both);
  });

  it("liest die Wallbox: complete zählt nur freigegeben, error wie fehlende Werte", () => {
    const { deps, events, play } = setup(["charger@1", "meter.power@1"], { kind: "charger" });
    const monitor = new RunMonitor(deps);
    monitor.start();
    const box = (status: string, enabled: boolean, power: number) => ({
      ...{ "charger@1": { status, enabled }, "meter.power@1": { power } },
    });
    play(30, box("charging", true, 11_000));
    play(20, box("complete", false, 0));
    play(20, box("error", true, 0));
    expect(events.map((e) => e.event)).toEqual(["consumer.started"]);
    play(6, box("complete", true, 0));
    expect(events.map((e) => e.event)).toEqual(["consumer.started", "consumer.finished"]);
    monitor.stop();
  });

  it("meldet Beginn und Ende eines Laufs auch ohne Ereignis (abgesteckt)", () => {
    const { deps, events, play, changed } = setup(["charger@1"], { kind: "charger" });
    const monitor = new RunMonitor(deps);
    monitor.start();
    play(5, { "charger@1": { status: "charging", enabled: true } });
    expect(changed).toEqual(["washer"]);
    play(5, { "charger@1": { status: "idle", enabled: true } });
    expect(changed).toEqual(["washer", "washer"]);
    expect(events.map((e) => [e.event, e.assets])).toEqual([["consumer.started", ["washer"]]]);
    monitor.stop();
  });

  it("nimmt eine geänderte Schwelle und Wartezeit ab dem nächsten Zyklus", () => {
    const { deps, events, play, run } = setup(["meter.power@1"]);
    const monitor = new RunMonitor(deps);
    monitor.start();
    play(30, { "meter.power@1": { power: 40 } });
    expect(events).toHaveLength(1);
    Object.assign(run, { threshold: 50, delay: 1 });
    play(1.5, { "meter.power@1": { power: 40 } });
    expect(events.map((e) => e.event)).toEqual(["consumer.started", "consumer.finished"]);
    monitor.stop();
  });

  it("wertet Daten ohne Qualität good nicht aus", () => {
    const { deps, events, play, plant } = setup(["meter.power@1"], { kind: "meter" });
    const monitor = new RunMonitor(deps);
    monitor.start();
    play(10, { "meter.power@1": { power: 500 } });
    plant.quality = "stale";
    play(30, { "meter.power@1": { power: 0 } });
    expect(events.map((e) => e.event)).toEqual(["consumer.started"]);
    monitor.stop();
  });

  it("setzt einen Lauf nach einem Neustart fort und verwirft einen alten Stand", () => {
    const { deps, events, play, clock } = setup(["meter.power@1"]);
    const first = new RunMonitor(deps);
    first.start();
    play(60, { "meter.power@1": { power: 500 } });
    first.stop();
    clock.advance(2 * MINUTE);
    const second = new RunMonitor(deps);
    second.start();
    play(8, { "meter.power@1": { power: 500 } });
    play(6, { "meter.power@1": { power: 0 } });
    expect(events.map((e) => e.event)).toEqual(["consumer.started", "consumer.finished"]);
    expect(events[1]?.data).toMatchObject({ minutes: 70 });

    play(10, { "meter.power@1": { power: 500 } });
    second.stop();
    clock.advance(13 * 60 * MINUTE);
    const third = new RunMonitor(deps);
    third.start();
    play(10, { "meter.power@1": { power: 0 } });
    expect(events).toHaveLength(3);
    third.stop();
  });

  it("schreibt nur beim Phasenwechsel und während eines Laufs alle 5 min", () => {
    const { deps, play, settings } = setup(["meter.power@1"]);
    const set = vi.spyOn(settings, "set");
    const monitor = new RunMonitor(deps);
    monitor.start();
    play(30, { "meter.power@1": { power: 0 } });
    expect(set).not.toHaveBeenCalled();
    // Beginn und Start, danach alle 5 min
    play(21.5, { "meter.power@1": { power: 500 } });
    expect(set).toHaveBeenCalledTimes(2 + 4);
    expect(set).toHaveBeenLastCalledWith(RUNS_KEY, expect.objectContaining({ saved: 51 * MINUTE }));
    monitor.stop();
    expect(set).toHaveBeenCalledTimes(7);
  });
});
