import type { Decision, SettingValues, SiteNode } from "@voltgate/sdk/schema";
import { FakeClock } from "@voltgate/sdk/testing";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ConsumerTimers } from "../../src/control/allocator.js";
import { ConsumerStates } from "../../src/control/consumer-states.js";
import { consumersOf } from "../../src/control/consumers.js";
import { ControlStore } from "../../src/control/control-store.js";
import type { CycleState } from "../../src/control/cycle.js";
import { buildImage } from "../../src/control/process-image.js";
import { PHASE_BLOCK_MS } from "../../src/control/write.js";
import { SettingsRepo } from "../../src/db/settings-repo.js";
import { freshDb, node } from "./plant.js";

const NODES: SiteNode[] = [
  node("pumpe", "consumer", null, { device: "pumpe", capability: "switch@1" }),
  node("herd", "consumer", null, { device: "herd", capability: "meter.power@1" }),
];

let clock: FakeClock;
let store: ControlStore;
let states: ConsumerStates;
/** Werte je `<device>/<capability>/<key>` */
let values: Record<string, unknown>;

beforeEach(() => {
  clock = new FakeClock();
  store = new ControlStore(new SettingsRepo(freshDb()));
  states = new ConsumerStates(store, clock);
  values = { "pumpe/switch@1/on": false, "herd/meter.power@1/power": 300 };
});

function cycle(settings: SettingValues = {}): CycleState {
  const read = (device: string, capability: string) =>
    Object.entries(values)
      .filter(([key]) => key.startsWith(`${device}/${capability}/`))
      .map(([key, value]) => ({
        ...{ device, capability, key: key.split("/")[2] ?? "", value },
        ...{ ts: clock.now(), quality: "good" as const },
      }));
  return {
    ...{ nodes: NODES, consumers: consumersOf(NODES, store) },
    settings: { ...store.settings(), dryRun: false, ...settings },
    image: buildImage(NODES, read, clock.now()),
  };
}

const decision = (action: Decision["action"]): Decision => ({
  ...{ consumer: "pumpe", action, changed: true, reason: { key: "x" } },
});

const timersOf = (id: string): ConsumerTimers => ({ ...states.get(id)! });

describe("ConsumerStates: Schutzzeiten", () => {
  it("stellt gespeicherte Zeiten wieder her, ohne Eintrag „aus seit dem Start“", () => {
    const since = clock.now() - 60_000;
    const times = { on: true, since, lastOff: since - 1, lastPhaseSwitch: null, limitOffAt: null };
    store.setConsumerTimes(new Map([["pumpe", times]]), ["pumpe"]);
    values["pumpe/switch@1/on"] = true;
    states.observe(cycle());
    expect(states.get("pumpe")).toMatchObject(times);
    expect(states.isOn("pumpe")).toBe(true);
    expect(states.get("herd")).toMatchObject({ on: false, since: null, lastOff: clock.now() });
    expect(states.isOn("gibtsnicht")).toBe(false);
  });

  it("speichert nur bei einer Änderung und nur schaltbare Verbraucher", () => {
    const save = vi.spyOn(store, "setConsumerTimes");
    states.observe(cycle());
    states.persist(cycle().consumers);
    expect(save).toHaveBeenCalledTimes(1);
    expect([...store.consumerTimes().keys()]).toEqual(["pumpe"]);
    clock.advance(10_000);
    states.observe(cycle());
    states.persist(cycle().consumers);
    expect(save).toHaveBeenCalledTimes(1);
    values["pumpe/switch@1/on"] = true;
    states.observe(cycle());
    states.persist(cycle().consumers);
    expect(save).toHaveBeenCalledTimes(2);
    expect(store.consumerTimes().get("pumpe")).toMatchObject({ on: true, since: clock.now() });
  });

  it("nach einem Neustart ohne Änderung wird nicht erneut gespeichert", () => {
    states.observe(cycle());
    states.persist(cycle().consumers);
    const save = vi.spyOn(store, "setConsumerTimes");
    const restarted = new ConsumerStates(store, clock);
    restarted.observe(cycle());
    restarted.persist(cycle().consumers);
    expect(save).not.toHaveBeenCalled();
  });

  it("entfernte Verbraucher fallen heraus", () => {
    states.observe(cycle());
    states.observe({ ...cycle(), consumers: [] });
    expect(states.all().size).toBe(0);
  });
});

describe("ConsumerStates: Entscheidungen", () => {
  it("außerhalb des Schattenbetriebs zählt das Gerät, im Schattenbetrieb die Entscheidung", () => {
    states.observe(cycle());
    states.apply(decision("on"), undefined, cycle());
    expect(states.isOn("pumpe")).toBe(false);
    states.apply(decision("on"), undefined, cycle({ dryRun: true }));
    expect(states.get("pumpe")).toMatchObject({ on: true, since: clock.now() });
    states.observe(cycle({ dryRun: true }));
    expect(states.isOn("pumpe")).toBe(true);
  });

  it("übernimmt die Zeiten der Verteilung; unbekannte Verbraucher bleiben ohne Zustand", () => {
    states.observe(cycle());
    states.apply(decision("off"), { ...timersOf("pumpe"), pendingOnSince: 42 }, cycle());
    expect(states.get("pumpe")?.pendingOnSince).toBe(42);
    states.apply({ ...decision("on"), consumer: "gibtsnicht" }, undefined, cycle());
    expect(states.get("gibtsnicht")).toBeUndefined();
  });

  it("eine Sperre der Phasen während des Zyklus geht vor die Zeiten der Verteilung", () => {
    states.observe(cycle());
    const timers = timersOf("pumpe");
    states.blockPhases("pumpe");
    states.apply(decision("off"), timers, cycle());
    const until = clock.now() + PHASE_BLOCK_MS;
    expect(states.get("pumpe")?.phaseBlockedUntil).toBe(until);
    states.apply(decision("off"), { ...timers, phaseBlockedUntil: until + 1 }, cycle());
    expect(states.get("pumpe")?.phaseBlockedUntil).toBe(until + 1);
    states.blockPhases("gibtsnicht");
    expect(states.get("gibtsnicht")).toBeUndefined();
  });

  it("eine neue Nennleistung verwirft nur die gelernte Leistung", () => {
    Object.assign(values, { "pumpe/switch@1/on": true, "pumpe/meter.power@1/power": 900 });
    states.observe(cycle());
    expect(states.get("pumpe")?.learnedPower).toBe(900);
    states.forgetLearned("pumpe");
    states.forgetLearned("gibtsnicht");
    expect(states.get("pumpe")).toMatchObject({ on: true, learnedPower: null });
    expect(states.get("gibtsnicht")).toBeUndefined();
  });
});

it("ConsumerStates: Laufzustand und Einträge fürs Abbild der Strategien", () => {
  values["pumpe/switch@1/on"] = true;
  states.observe(cycle());
  expect(states.runs(cycle())).toEqual(
    new Map([
      ["pumpe", "running"],
      ["herd", "running"],
    ]),
  );
  const common = { mode: "smart", charger: null };
  expect(states.imageConsumers(cycle())).toEqual([
    { ...common, id: "pumpe", kind: "switch", priority: 1, on: true, power: null, reachable: true },
    { ...common, id: "herd", kind: "meter", priority: 2, on: null, power: 300, reachable: false },
  ]);
});
