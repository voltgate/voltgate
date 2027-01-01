import { FakeClock } from "@voltgate/sdk/testing";
import { describe, expect, it } from "vitest";
import {
  allocate,
  chargerBounds,
  outlookThreshold,
  switchOnThresholdOf,
  type AllocConsumer,
  type BatteryInput,
  type ChargerInput,
  type ConsumerDirective,
  type ConsumerParams,
} from "../../src/control/allocator.js";
import type { Headrooms } from "../../src/control/circuits.js";

const PARAMS: ConsumerParams = {
  nominalPower: null,
  sunShare: 100,
  gridTolerance: 0,
  onDelay: 60,
  offDelay: 180,
  minRuntime: 0,
  minOffTime: 0,
  minPower: null,
  maxPower: null,
  safeState: "off",
  onManual: "expire",
  expireAt: "00:00",
  phaseSwitch: "auto",
  phaseSwitchDelay: 300,
};

const TIMERS = {
  since: null,
  lastOff: null,
  pendingOnSince: null,
  pendingOffSince: null,
  phasePendingSince: null,
  lastPhaseSwitch: null,
  currentRaisedAt: null,
  currentLoweredAt: null,
  phaseBlockedUntil: null,
  limitOffAt: null,
};

function plug(
  id: string,
  nominalPower: number,
  params: Partial<ConsumerParams> = {},
): AllocConsumer {
  return {
    id,
    kind: "switch",
    mode: "smart",
    params: { ...PARAMS, nominalPower, ...params },
    on: false,
    load: null,
    learnedPower: null,
    reachable: true,
    path: [],
    timers: TIMERS,
  };
}

function wallbox(
  params: Partial<ConsumerParams> = {},
  charger: Partial<ChargerInput> = {},
  id = "auto",
): AllocConsumer {
  const base = { status: "connected", current: 6, minCurrent: 6, maxCurrent: 16, phases: 3 };
  return {
    ...plug(id, 0, params),
    kind: "charger",
    charger: { ...base, switchable: false, ...charger },
  };
}

/**
 * Kleine Anlage: `surplus` ist der Überschuss ohne geregelte Verbraucher; das Netz ergibt sich aus
 * dem Überschuss und der Leistung der laufenden Verbraucher. Ein Zyklus dauert 10 s.
 */
class Plant {
  readonly clock = new FakeClock();
  /** Abstand der Zyklen [ms] */
  tick = 10_000;
  surplus = 0;
  batteries: BatteryInput[] = [];
  reserve = 0;
  batteryUnmeasured = false;
  /** Spielraum der Grenzen ohne die geregelten Verbraucher */
  headrooms: Headrooms = new Map();

  constructor(readonly consumers: AllocConsumer[]) {}

  cycle() {
    const grid = -this.surplus + this.consumers.reduce((sum, c) => sum + (c.load ?? 0), 0);
    const now = this.clock.now();
    const input = { now, grid, batteries: this.batteries, reserve: this.reserve };
    const batteryUnmeasured = this.batteryUnmeasured;
    const result = allocate({
      ...input,
      batteryUnmeasured,
      headrooms: this.headrooms,
      consumers: this.consumers,
    });
    for (const decision of result.decisions) this.apply(decision, result.timers, now);
    this.clock.advance(this.tick);
    return result;
  }

  /** `n` Zyklen; liefert das letzte Ergebnis */
  run(n: number) {
    let last = this.cycle();
    for (let i = 1; i < n; i++) last = this.cycle();
    return last;
  }

  get(id: string): AllocConsumer {
    const consumer = this.consumers.find((c) => c.id === id);
    if (!consumer) throw new Error(id);
    return consumer;
  }

  private apply(
    decision: ReturnType<typeof allocate>["decisions"][number],
    timers: Map<string, AllocConsumer["timers"]>,
    now: number,
  ) {
    const consumer = this.get(decision.consumer);
    consumer.timers = timers.get(consumer.id) ?? consumer.timers;
    const on = decision.action === "on";
    if (on !== consumer.on)
      consumer.timers = { ...consumer.timers, ...(on ? { since: now } : { lastOff: now }) };
    consumer.on = on;
    if (consumer.charger && decision.value !== undefined) consumer.charger.current = decision.value;
    if (consumer.charger && decision.phases !== undefined)
      consumer.charger.phases = decision.phases;
    consumer.load = !on
      ? null
      : consumer.charger
        ? consumer.charger.current * 230 * consumer.charger.phases
        : (consumer.params.nominalPower ?? 0);
  }
}

const reasonOf = (result: ReturnType<typeof allocate>, id: string) =>
  result.decisions.find((d) => d.consumer === id)?.reason.key;

describe("allocate", () => {
  it("schaltet erst nach onDelay ein", () => {
    const plant = new Plant([plug("trockner", 1800)]);
    plant.surplus = 2000;
    const first = plant.cycle();
    expect(reasonOf(first, "trockner")).toBe("core.reason.onDelay");
    expect(plant.get("trockner").on).toBe(false);
    plant.run(5); // 50 s
    expect(plant.get("trockner").on).toBe(false);
    const switched = plant.run(2); // 70 s
    expect(plant.get("trockner").on).toBe(true);
    expect(switched.decisions[0]).toMatchObject({
      changed: false,
      reason: { key: "core.reason.surplus" },
    });
  });

  it("schaltet erst nach offDelay aus", () => {
    const plant = new Plant([plug("trockner", 1800)]);
    plant.surplus = 2000;
    plant.run(14); // an seit 60 s: Mindestlaufzeit (mindestens 60 s) vorbei
    expect(plant.get("trockner").on).toBe(true);
    plant.surplus = 1000;
    expect(reasonOf(plant.cycle(), "trockner")).toBe("core.reason.offDelay");
    plant.run(16); // 170 s
    expect(plant.get("trockner").on).toBe(true);
    plant.run(2);
    expect(plant.get("trockner").on).toBe(false);
  });

  it("schaltet ein Gerät aus, das überwiegend aus dem Netz liefe", () => {
    const plant = new Plant([plug("trockner", 1800)]);
    plant.surplus = 2000;
    plant.run(8);
    plant.surplus = 400;
    const result = plant.run(20);
    expect(plant.get("trockner").on).toBe(false);
    expect(result.decisions[0]?.reason).toEqual({
      key: "core.reason.waitingSurplus",
      params: { available: 400, need: 1800 },
    });
  });

  it("zieht Entladung ab; Ladung zählt erst ab priorityUntilSoc", () => {
    const plant = new Plant([plug("trockner", 1000, { onDelay: 0 })]);
    plant.surplus = 1500;
    plant.batteries = [{ power: 800, soc: 80, priorityUntilSoc: 50 }];
    expect(plant.cycle().available).toBe(700);
    expect(plant.get("trockner").on).toBe(false);

    const charging = new Plant([plug("trockner", 1000, { onDelay: 0 })]);
    charging.surplus = 0;
    charging.batteries = [{ power: -1500, soc: 40, priorityUntilSoc: 50 }];
    const below = charging.cycle();
    expect(below.available).toBe(0);
    expect(reasonOf(below, "trockner")).toBe("core.reason.batteryPriority");
    charging.batteries = [{ power: -1500, soc: 60, priorityUntilSoc: 50 }];
    expect(charging.cycle().available).toBe(1500);
    expect(charging.get("trockner").on).toBe(true);
  });

  it("minRuntime verhindert das Ausschalten, minOffTime das Wiedereinschalten", () => {
    const plant = new Plant([
      plug("pumpe", 500, { onDelay: 0, offDelay: 0, minRuntime: 600, minOffTime: 300 }),
    ]);
    plant.surplus = 1000;
    plant.cycle();
    plant.surplus = 0;
    expect(reasonOf(plant.run(30), "pumpe")).toBe("core.reason.minRuntime");
    expect(plant.get("pumpe").on).toBe(true);
    plant.run(31);
    expect(plant.get("pumpe").on).toBe(false);
    plant.surplus = 1000;
    expect(reasonOf(plant.run(5), "pumpe")).toBe("core.reason.minOffTime");
    expect(plant.get("pumpe").on).toBe(false);
    plant.run(30);
    expect(plant.get("pumpe").on).toBe(true);
  });

  it("sunShare 50 % schaltet bei der Hälfte der Nennleistung ein", () => {
    const plant = new Plant([plug("heizstab", 2000, { sunShare: 50, onDelay: 0 })]);
    plant.surplus = 999;
    plant.cycle();
    expect(plant.get("heizstab").on).toBe(false);
    plant.surplus = 1000;
    plant.cycle();
    expect(plant.get("heizstab").on).toBe(true);
  });

  it("gibt einen Überschuss, der nur für einen reicht, an Priorität 1", () => {
    const plant = new Plant([plug("eins", 1000), plug("zwei", 1000)]);
    plant.surplus = 1500;
    const result = plant.run(8);
    expect(plant.get("eins").on).toBe(true);
    expect(plant.get("zwei").on).toBe(false);
    expect(reasonOf(result, "zwei")).toBe("core.reason.waitingSurplus");
  });

  it("begrenzt den Strom der Wallbox auf minCurrent und maxCurrent", () => {
    const plant = new Plant([wallbox({ onDelay: 0, offDelay: 600 })]);
    plant.surplus = 5000;
    expect(plant.cycle().decisions[0]).toMatchObject({ action: "on", value: 7 });
    plant.surplus = 20_000;
    expect(plant.cycle().decisions[0]).toMatchObject({ value: 16, changed: true });
    plant.surplus = 4000;
    expect(plant.cycle().decisions[0]).toMatchObject({ action: "on", value: 6 });
    const limited = new Plant([wallbox({ onDelay: 0, maxPower: 6900 })]);
    limited.surplus = 20_000;
    expect(limited.cycle().decisions[0]?.value).toBe(10);
  });

  it("setzt die Modi on und off durch", () => {
    const on = { ...plug("an", 1000), mode: "on" as const };
    const off = { ...plug("aus", 1000), mode: "off" as const, on: true };
    const plant = new Plant([on, off]);
    const result = plant.cycle();
    expect(result.decisions).toEqual([
      { consumer: "an", action: "on", changed: true, reason: { key: "core.reason.modeOn" } },
      { consumer: "aus", action: "off", changed: true, reason: { key: "core.reason.modeOff" } },
    ]);
  });

  it("schaltet ohne bekannte Leistung nicht und nutzt die gelernte", () => {
    const plant = new Plant([plug("unbekannt", 0, { nominalPower: null, onDelay: 0 })]);
    plant.surplus = 5000;
    expect(reasonOf(plant.cycle(), "unbekannt")).toBe("core.reason.noPower");
    plant.get("unbekannt").learnedPower = 1200;
    plant.cycle();
    expect(plant.get("unbekannt").on).toBe(true);
  });

  it("hält nicht erreichbare Verbraucher an: keine Änderung, Leistung bleibt belegt", () => {
    const stale = { ...plug("stale", 1000), on: true, load: 1000, reachable: false };
    const plant = new Plant([stale, plug("zwei", 1000, { onDelay: 0 })]);
    plant.surplus = 1500;
    const result = plant.cycle();
    expect(result.decisions[0]).toMatchObject({
      action: "on",
      changed: false,
      reason: { key: "core.reason.unreachable" },
    });
    expect(plant.get("zwei").on).toBe(false);
  });

  it("anderes Gerät unter der Adresse: wie nicht erreichbar, mit eigener Begründung", () => {
    const other = { ...plug("anders", 1000), on: true, load: 1000, reachable: false };
    const plant = new Plant([{ ...other, identityMismatch: true }]);
    plant.surplus = 1500;
    expect(plant.cycle().decisions[0]).toMatchObject({
      action: "on",
      changed: false,
      reason: { key: "core.reason.identityMismatch" },
    });
  });

  it("Stromkreis mit 16 A: zwei Wallboxen bekommen zusammen nie mehr als 16 A", () => {
    const boxes = ["eins", "zwei"].map((id) =>
      wallbox({ onDelay: 0, offDelay: 0 }, { maxCurrent: 10 }, id),
    );
    for (const box of boxes) box.path = ["kreis"];
    const plant = new Plant(boxes);
    plant.headrooms = new Map([["kreis", { name: "Garage", w: Infinity, a: 16 }]]);
    for (const surplus of [5000, 9000, 20_000, 30_000]) {
      plant.surplus = surplus;
      const result = plant.cycle();
      const total = result.decisions
        .filter((d) => d.action === "on")
        .reduce((sum, d) => sum + (d.value ?? 0), 0);
      expect(total).toBeLessThanOrEqual(16);
    }
    expect(plant.get("eins").charger?.current).toBe(10);
    expect(plant.get("zwei").charger?.current).toBe(6);
  });

  it("Stromkreis: zu wenig Spielraum hält einen Verbraucher aus, Modus on wird zurückgeregelt", () => {
    const heater = { ...plug("heizer", 4000), path: ["kreis"] };
    const forced = { ...plug("ofen", 4000), mode: "on" as const, path: ["kreis"] };
    const plant = new Plant([heater]);
    plant.headrooms = new Map([["kreis", { name: "Keller", w: Infinity, a: 16 }]]);
    plant.surplus = 10_000;
    expect(plant.cycle().decisions[0]?.reason).toEqual({
      key: "core.reason.circuitLimit",
      params: { circuit: "Keller" },
    });
    const over = new Plant([forced]);
    over.headrooms = plant.headrooms;
    const result = over.cycle();
    expect(result.decisions[0]).toMatchObject({ action: "off" });
    expect(result.violations).toEqual([{ consumer: "ofen", node: "kreis", mode: "on" }]);
  });

  it("wählt vor dem Start sofort eine Phase, beim Laden erst nach phaseSwitchDelay drei", () => {
    const box = wallbox({ onDelay: 0, phaseSwitchDelay: 300 }, { switchable: true });
    const plant = new Plant([box]);
    plant.surplus = 3000;
    const first = plant.cycle();
    expect(first.decisions[0]).toMatchObject({ action: "on", value: 13, phases: 1 });
    plant.surplus = 10_000;
    expect(plant.cycle().decisions[0]?.reason).toEqual({
      key: "core.reason.phasePending3",
      params: { seconds: 300 },
    });
    plant.run(29);
    expect(plant.get("auto").charger?.phases).toBe(1);
    plant.run(1);
    expect(plant.get("auto").charger?.phases).toBe(3);
  });

  it("2,1 kW Überschuss, Wallbox auf drei Phasen: lädt nach onDelay mit einer Phase", () => {
    const plant = new Plant([wallbox({}, { switchable: true, current: 16 })]);
    plant.surplus = 2122;
    expect(plant.cycle().decisions[0]).toMatchObject({ action: "off", phases: 1 });
    expect(reasonOf(plant.cycle(), "auto")).toBe("core.reason.onDelay");
    expect(plant.run(5).decisions[0]).toMatchObject({ action: "on", value: 9 });
  });

  it("nennt vor dem Start die Schwelle für eine Phase, mit „3 Phasen“ die für drei", () => {
    const needAt = (params: Partial<ConsumerParams>) => {
      const plant = new Plant([wallbox(params, { switchable: true })]);
      plant.surplus = 1000;
      return plant.cycle().decisions[0]?.reason;
    };
    const waiting = (need: number) => ({
      key: "core.reason.waitingSurplus",
      params: { available: 1000, need },
    });
    expect(needAt({})).toEqual(waiting(1380));
    expect(needAt({ phaseSwitch: "3" })).toEqual(waiting(4140));
  });

  it("Sonnenanteil 50 %: eine Phase ab der halben Mindestleistung", () => {
    const plant = new Plant([wallbox({ sunShare: 50, onDelay: 0 }, { switchable: true })]);
    plant.surplus = 680;
    expect(plant.cycle().decisions[0]?.phases).toBeUndefined();
    plant.surplus = 700;
    expect(plant.cycle().decisions[0]).toMatchObject({ action: "on", value: 6, phases: 1 });
  });

  it("zwischen zwei Wechseln im Stillstand liegen 60 s; so lange steht der Wechsel als Grund da", () => {
    const box = wallbox({}, { switchable: true });
    const plant = new Plant([box]);
    box.timers = { ...TIMERS, lastPhaseSwitch: plant.clock.now() - 20_000 };
    plant.surplus = 3000;
    expect(plant.cycle().decisions[0]?.reason).toEqual({
      key: "core.reason.phasePending1",
      params: { seconds: 40 },
    });
    plant.run(3);
    expect(box.charger?.phases).toBe(3);
    plant.cycle();
    expect(box.charger?.phases).toBe(1);
  });

  it("während der Sperrzeit wechselt sie nicht bei jedem Ausschlag des Überschusses", () => {
    const box = wallbox({ minOffTime: 1800 }, { switchable: true });
    const plant = new Plant([box]);
    box.timers = { ...TIMERS, lastOff: plant.clock.now() };
    const switches: number[] = [];
    for (let i = 0; i < 150; i++) {
      plant.surplus = Math.floor(i / 7) % 2 === 0 ? 3000 : 6000;
      const phases = plant.cycle().decisions[0]?.phases;
      if (phases !== undefined) switches.push(phases);
    }
    expect(switches).toEqual([]);
  });

  it("meldet die ausgeschaltete Wallbox noch „lädt“, gilt die volle Verzögerung", () => {
    const plant = new Plant([wallbox({}, { switchable: true, status: "charging" })]);
    plant.surplus = 3000;
    expect(plant.cycle().decisions[0]?.reason).toEqual({
      key: "core.reason.phasePending1",
      params: { seconds: 300 },
    });
  });

  it("Ausschalten steht als Grund da, außer der Phasenwechsel kommt früher", () => {
    const reasonWith = (phaseSwitchDelay: number) => {
      const box = wallbox({ phaseSwitchDelay }, { switchable: true });
      const plant = new Plant([{ ...box, on: true, load: 4140 }]);
      plant.surplus = 2000;
      return plant.cycle().decisions[0]?.reason;
    };
    expect(reasonWith(300)?.key).toBe("core.reason.offDelay");
    expect(reasonWith(120)).toEqual({ key: "core.reason.phasePending1", params: { seconds: 120 } });
  });
});

describe("allocate: Strom einer Handschaltung", () => {
  const manual = (extra: Partial<AllocConsumer>, charger: Partial<ChargerInput> = {}) =>
    new Plant([
      { ...wallbox({}, charger), ...{ mode: "on", manual: true, on: true, load: 4140 }, ...extra },
    ]);

  it("gilt als Obergrenze; ohne ihn und im Modus „An“ gilt der höchste Strom", () => {
    expect(manual({ manualCurrent: 6 }).cycle().decisions[0]).toMatchObject({
      ...{ action: "on", value: 6, changed: false, reason: { key: "core.reason.manual" } },
    });
    expect(manual({}).cycle().decisions[0]).toMatchObject({ value: 16, changed: true });
    expect(manual({ manual: false }).cycle().decisions[0]?.value).toBe(16);
  });

  it("eine Grenze senkt ihn, danach gilt wieder der Strom vom Gerät", () => {
    const plant = manual({ manualCurrent: 12, path: ["kreis"] }, { current: 12 });
    const limit = (a: number) => {
      plant.headrooms = new Map([["kreis", { name: "Garage", w: Infinity, a }]]);
      return plant.cycle().decisions[0]?.value;
    };
    expect([limit(8), limit(32)]).toEqual([8, 12]);
  });

  it("liegt nie unter dem Mindeststrom und nie über der Höchstleistung", () => {
    expect(manual({ manualCurrent: 4 }).cycle().decisions[0]?.value).toBe(6);
    const params = { ...PARAMS, maxPower: 6900 };
    expect(manual({ manualCurrent: 16, params }).cycle().decisions[0]?.value).toBe(10);
  });
});

describe("allocate mit Vorgaben der Strategien", () => {
  const cheap = { key: "strategy-tariff.reason.cheapSlot", params: { price: 12 } };

  it("force-on schaltet ohne Überschuss ein und übernimmt die Begründung", () => {
    const heater = {
      ...plug("heizstab", 2000),
      directive: { kind: "force-on" as const, reason: cheap },
    };
    const plant = new Plant([heater]);
    plant.surplus = -500;
    const result = plant.cycle();
    expect(result.decisions[0]).toMatchObject({ action: "on", changed: true, reason: cheap });
  });

  it("force-off schaltet trotz Überschuss aus", () => {
    const heater = {
      ...plug("heizstab", 2000),
      on: true,
      power: 2000,
      directive: { kind: "force-off" as const, reason: cheap },
    };
    const plant = new Plant([heater]);
    plant.surplus = 5000;
    expect(plant.cycle().decisions[0]).toMatchObject({
      action: "off",
      changed: true,
      reason: cheap,
    });
  });

  it("Modus on/off des Nutzers schlägt jede Vorgabe", () => {
    const off = { ...plug("eins", 1000), mode: "off" as const };
    const on = { ...plug("zwei", 1000), mode: "on" as const };
    off.directive = { kind: "force-on", reason: cheap };
    on.directive = { kind: "force-off", reason: cheap };
    const result = new Plant([off, on]).cycle();
    expect(result.decisions[0]).toMatchObject({
      action: "off",
      reason: { key: "core.reason.modeOff" },
    });
    expect(result.decisions[1]).toMatchObject({
      action: "on",
      reason: { key: "core.reason.modeOn" },
    });
  });

  it("force-on respektiert die Grenzen der Stromkreise", () => {
    const heater = { ...plug("heizstab", 4000), path: ["kreis"] };
    heater.directive = { kind: "force-on", reason: cheap };
    const plant = new Plant([heater]);
    plant.headrooms = new Map([["kreis", { name: "Keller", w: Infinity, a: 10 }]]);
    const result = plant.cycle();
    expect(result.decisions[0]).toMatchObject({
      action: "off",
      reason: { key: "core.reason.circuitLimit", params: { circuit: "Keller" } },
    });
    expect(result.violations).toEqual([]);
  });

  it("force-on einer Wallbox lädt mit dem höchsten Strom unter der Grenze", () => {
    const box = { ...wallbox(), path: ["kreis"] };
    box.directive = { kind: "force-on", reason: cheap };
    const plant = new Plant([box]);
    plant.headrooms = new Map([["kreis", { name: "Garage", w: Infinity, a: 13 }]]);
    expect(plant.cycle().decisions[0]).toMatchObject({ action: "on", value: 13 });
  });

  it("min-power lädt die Wallbox mit mindestens der Vorgabe, bei Überschuss mehr", () => {
    const box = wallbox();
    box.directive = { kind: "min-power", value: 6900, reason: cheap };
    const plant = new Plant([box]);
    plant.surplus = 0;
    // 6900 W / (230 V × 3) = 10 A
    expect(plant.cycle().decisions[0]).toMatchObject({ action: "on", value: 10, reason: cheap });
    // Überschuss für 16 A (11040 W = 16 A × 230 V × 3)
    plant.surplus = 11_040;
    expect(plant.cycle().decisions[0]).toMatchObject({ value: 16 });
  });

  it("force-off hält einen laufenden Verbraucher bis zum Ende der Mindestlaufzeit", () => {
    const heater = { ...plug("heizstab", 2000, { minRuntime: 300 }), on: true, load: 2000 };
    const plant = new Plant([heater]);
    heater.timers = { ...TIMERS, since: plant.clock.now() - 120_000 };
    heater.directive = { kind: "force-off", reason: cheap };
    const held = plant.cycle();
    expect(held.decisions[0]).toMatchObject({
      action: "on",
      changed: false,
      reason: { key: "core.reason.minRuntime", params: { seconds: 180 } },
    });
    plant.clock.advance(170_000); // 300 s gelaufen
    expect(plant.cycle().decisions[0]).toMatchObject({ action: "off", reason: cheap });
  });

  it("force-on wartet die Sperrzeit nach dem Ausschalten ab", () => {
    const heater = plug("heizstab", 2000, { minOffTime: 600 });
    const plant = new Plant([heater]);
    heater.timers = { ...TIMERS, lastOff: plant.clock.now() - 60_000 };
    heater.directive = { kind: "force-on", reason: cheap };
    expect(plant.cycle().decisions[0]).toMatchObject({
      action: "off",
      changed: false,
      reason: { key: "core.reason.minOffTime", params: { seconds: 540 } },
    });
    plant.clock.advance(530_000);
    expect(plant.cycle().decisions[0]).toMatchObject({ action: "on", reason: cheap });
  });

  it("min-power einer Wallbox wartet die Sperrzeit ab", () => {
    const box = wallbox({ minOffTime: 300 });
    const plant = new Plant([box]);
    box.timers = { ...TIMERS, lastOff: plant.clock.now() - 100_000 };
    box.directive = { kind: "min-power", value: 4140, reason: cheap };
    expect(plant.cycle().decisions[0]).toMatchObject({
      action: "off",
      reason: { key: "core.reason.minOffTime" },
    });
  });

  it("Modus An/Aus des Nutzers wirkt sofort, auch während der Schutzzeiten", () => {
    const off = { ...plug("eins", 1000, { minRuntime: 600 }), mode: "off" as const, on: true };
    const on = { ...plug("zwei", 1000, { minOffTime: 600 }), mode: "on" as const };
    const plant = new Plant([off, on]);
    off.timers = { ...TIMERS, since: plant.clock.now() - 10_000 };
    on.timers = { ...TIMERS, lastOff: plant.clock.now() - 10_000 };
    const result = plant.cycle();
    expect(result.decisions.map((d) => [d.action, d.changed])).toEqual([
      ["off", true],
      ["on", true],
    ]);
  });

  it("die Wallbox ohne Auto bleibt trotz Vorgabe aus", () => {
    const box = wallbox({}, { status: "idle" });
    box.directive = { kind: "min-power", value: 4140, reason: cheap };
    const result = new Plant([box]).cycle();
    expect(result.decisions[0]).toMatchObject({
      action: "off",
      reason: { key: "core.reason.noVehicle" },
    });
  });
});

describe("allocate: Schutzgrenze 60 s (MIN_SWITCH_INTERVAL_MS)", () => {
  const cheap = { key: "strategy-tariff.reason.cheapSlot", params: { price: 12 } };
  const fast = { onDelay: 0, offDelay: 0, minRuntime: 0, minOffTime: 0 };

  /** Laufender Verbraucher, seit `seconds` an */
  function runningFor(plant: Plant, consumer: AllocConsumer, seconds: number) {
    Object.assign(consumer, { on: true, load: consumer.params.nominalPower ?? 0 });
    consumer.timers = { ...TIMERS, since: plant.clock.now() - seconds * 1000 };
  }

  it("minRuntime 0: ein laufender Verbraucher bleibt bis 59 s an, ab 60 s darf er aus", () => {
    const pump = plug("pumpe", 500, fast);
    const plant = new Plant([pump]);
    runningFor(plant, pump, 49);
    expect(plant.cycle().decisions[0]).toMatchObject({
      action: "on",
      reason: { key: "core.reason.minRuntime", params: { seconds: 11 } },
    });
    expect(plant.cycle().decisions[0]?.action).toBe("on"); // 59 s gelaufen
    plant.clock.advance(1000);
    expect(plant.cycle().decisions[0]).toMatchObject({ action: "off", changed: true });
  });

  it("force-off mit minRuntime 0 wartet ebenso bis 60 s", () => {
    const heater = plug("heizstab", 2000, fast);
    const plant = new Plant([heater]);
    runningFor(plant, heater, 59);
    heater.directive = { kind: "force-off", reason: cheap };
    expect(plant.cycle().decisions[0]).toMatchObject({
      action: "on",
      reason: { key: "core.reason.minRuntime", params: { seconds: 1 } },
    });
    expect(plant.cycle().decisions[0]).toMatchObject({ action: "off", reason: cheap });
  });

  it("minOffTime 0: ein ausgeschalteter Verbraucher bleibt bis 59 s aus", () => {
    const pump = plug("pumpe", 500, fast);
    const plant = new Plant([pump]);
    plant.surplus = 1000;
    pump.timers = { ...TIMERS, lastOff: plant.clock.now() - 49_000 };
    expect(plant.cycle().decisions[0]).toMatchObject({
      action: "off",
      reason: { key: "core.reason.minOffTime", params: { seconds: 11 } },
    });
    expect(plant.cycle().decisions[0]?.action).toBe("off"); // 59 s
    plant.clock.advance(1000);
    expect(plant.cycle().decisions[0]).toMatchObject({ action: "on", changed: true });
  });

  it("force-on und min-power mit minOffTime 0 warten ebenso bis 60 s", () => {
    const heater = plug("heizstab", 2000, fast);
    const box = wallbox(fast);
    const plant = new Plant([heater, box]);
    const lastOff = plant.clock.now() - 59_000;
    heater.timers = { ...TIMERS, lastOff };
    box.timers = { ...TIMERS, lastOff };
    heater.directive = { kind: "force-on", reason: cheap };
    box.directive = { kind: "min-power", value: 4140, reason: cheap };
    const held = plant.cycle();
    expect(held.decisions.map((d) => [d.action, d.reason.key])).toEqual([
      ["off", "core.reason.minOffTime"],
      ["off", "core.reason.minOffTime"],
    ]);
    const released = plant.cycle();
    expect(released.decisions.map((d) => [d.action, d.reason.key])).toEqual([
      ["on", cheap.key],
      ["on", cheap.key],
    ]);
  });

  it("ein größerer eingestellter Wert gilt unverändert", () => {
    const pump = plug("pumpe", 500, { ...fast, minOffTime: 300 });
    const plant = new Plant([pump]);
    plant.surplus = 1000;
    pump.timers = { ...TIMERS, lastOff: plant.clock.now() - 100_000 };
    expect(plant.cycle().decisions[0]?.reason).toEqual({
      key: "core.reason.minOffTime",
      params: { seconds: 200 },
    });
  });

  it("Modus An/Aus und Stromkreisgrenze wirken sofort", () => {
    const off = { ...plug("eins", 1000, fast), mode: "off" as const };
    const on = { ...plug("zwei", 1000, fast), mode: "on" as const };
    const limited = { ...plug("drei", 4000, fast), path: ["kreis"] };
    const plant = new Plant([off, on, limited]);
    plant.surplus = 10_000;
    plant.headrooms = new Map([["kreis", { name: "Keller", w: Infinity, a: 10 }]]);
    runningFor(plant, off, 5);
    runningFor(plant, limited, 5);
    on.timers = { ...TIMERS, lastOff: plant.clock.now() - 5000 };
    const result = plant.cycle();
    expect(result.decisions.map((d) => [d.action, d.changed, d.reason.key])).toEqual([
      ["off", true, "core.reason.modeOff"],
      ["on", true, "core.reason.modeOn"],
      ["off", true, "core.reason.circuitLimit"],
    ]);
  });

  it("phaseSwitchDelay 0: Wechsel frühestens 60 s nach Beginn des Bedarfs", () => {
    const box = wallbox({ ...fast, phaseSwitchDelay: 0, offDelay: 600 }, { switchable: true });
    Object.assign(box, { on: true, load: 4140 });
    const plant = new Plant([box]);
    plant.surplus = 3000; // reicht nur für eine Phase
    plant.run(6); // 0 … 50 s
    expect(box.charger?.phases).toBe(3);
    plant.cycle(); // 60 s
    expect(box.charger?.phases).toBe(1);
  });

  it("phaseSwitchDelay 0: Wechsel frühestens 60 s nach dem vorigen", () => {
    const box = wallbox({ ...fast, phaseSwitchDelay: 0 }, { switchable: true });
    const plant = new Plant([box]);
    const now = plant.clock.now();
    box.timers = { ...TIMERS, phasePendingSince: now - 120_000, lastPhaseSwitch: now - 30_000 };
    plant.surplus = 3000;
    plant.run(3); // 30 … 50 s nach dem vorigen Wechsel
    expect(box.charger?.phases).toBe(3);
    plant.cycle();
    expect(box.charger?.phases).toBe(1);
  });

  it("fest eingestellte Phasen gelten sofort", () => {
    const box = wallbox({ ...fast, phaseSwitch: "1" }, { switchable: true });
    const plant = new Plant([box]);
    box.timers = { ...TIMERS, lastPhaseSwitch: plant.clock.now() - 5000 };
    expect(plant.cycle().decisions[0]?.phases).toBe(1);
  });
});

describe("allocate: Grenzen, die gegriffen haben (limiting)", () => {
  const garage = (a: number): Headrooms => new Map([["kreis", { name: "Garage", w: Infinity, a }]]);

  it("Modus „An“: Wallbox auf die Grenze gekürzt, Schaltgerät über der Grenze zurückgeregelt", () => {
    const box = { ...wallbox(), mode: "on" as const, path: ["kreis"] };
    const plant = new Plant([box]);
    plant.headrooms = garage(10);
    const result = plant.cycle();
    expect(result.decisions[0]).toMatchObject({ action: "on", value: 10 });
    expect(result.limiting).toEqual(["kreis"]);
    const oven = new Plant([{ ...plug("ofen", 4000), mode: "on" as const, path: ["kreis"] }]);
    oven.headrooms = garage(16);
    const over = oven.cycle();
    expect(over.violations).toEqual([{ consumer: "ofen", node: "kreis", mode: "on" }]);
    expect(over.limiting).toEqual(["kreis"]);
  });

  it("Smart: gekürzter Ladestrom und verhindertes Einschalten; die Entscheidungen bleiben gleich", () => {
    const box = { ...wallbox({ onDelay: 0 }), path: ["kreis"] };
    const plant = new Plant([box]);
    plant.headrooms = garage(10);
    plant.surplus = 20_000;
    const capped = plant.cycle();
    expect(capped.decisions[0]).toMatchObject({ action: "on", value: 10 });
    expect(capped.limiting).toEqual(["kreis"]);
    const heater = new Plant([{ ...plug("heizer", 4000), path: ["kreis"] }]);
    heater.headrooms = garage(16);
    heater.surplus = 10_000;
    const prevented = heater.cycle();
    expect(reasonOf(prevented, "heizer")).toBe("core.reason.circuitLimit");
    expect(prevented.limiting).toEqual(["kreis"]);
  });

  it("leer, wenn keine Grenze die Entscheidung bestimmt", () => {
    const box = { ...wallbox({ onDelay: 0 }), path: ["kreis"] };
    const plant = new Plant([box, { ...plug("lampe", 100, { onDelay: 0 }), path: ["kreis"] }]);
    plant.headrooms = garage(16);
    plant.surplus = 5600; // 8 A auf drei Phasen, unter der Grenze
    const result = plant.cycle();
    expect(result.decisions[0]).toMatchObject({ action: "on", value: 8 });
    expect(result.limiting).toEqual([]);
    expect(new Plant([plug("frei", 1000)]).cycle().limiting).toEqual([]);
  });
});

describe("allocate ohne Messung", () => {
  /** Kreis „bad“ ohne gültige Messung, Spielraum reichlich */
  const unmeasured = (): Headrooms =>
    new Map([["bad", { name: "Bad", w: Infinity, a: 32, unmeasured: true }]]);
  const inBad = (consumer: AllocConsumer): AllocConsumer => ({ ...consumer, path: ["bad"] });

  it("Kreis ohne Messung: Aus bleibt aus, auch bei Überschuss und im Modus „An“", () => {
    const plant = new Plant([
      inBad(plug("heizer", 1000)),
      { ...inBad(plug("ofen", 500)), mode: "on" },
    ]);
    plant.surplus = 5000;
    plant.headrooms = unmeasured();
    const result = plant.run(10);
    expect(plant.get("heizer").on).toBe(false);
    expect(plant.get("ofen").on).toBe(false);
    expect(result.decisions.find((d) => d.consumer === "heizer")?.reason).toEqual({
      key: "core.reason.circuitUnmeasured",
      params: { circuit: "Bad" },
    });
    expect(result.limiting).toEqual(["bad"]);
  });

  it("Kreis ohne Messung: An bleibt an, auch ohne Überschuss; die Leistung bleibt belegt", () => {
    const heater = { ...inBad(plug("heizer", 1000)), on: true, load: 1000 };
    const plant = new Plant([heater, plug("trockner", 800)]);
    plant.surplus = 900;
    plant.headrooms = unmeasured();
    plant.run(30);
    expect(plant.get("heizer").on).toBe(true);
    expect(plant.get("trockner").on).toBe(false);
    plant.surplus = -3000;
    const result = plant.run(30);
    expect(plant.get("heizer").on).toBe(true);
    expect(reasonOf(result, "heizer")).toBe("core.reason.circuitUnmeasured");
  });

  it("Kreis ohne Messung: Die Wallbox erhöht ihren Strom nicht, senkt ihn aber", () => {
    const car = { ...inBad(wallbox({}, { current: 10 })), on: true, load: 6900 };
    const plant = new Plant([car]);
    plant.surplus = 20_000;
    plant.headrooms = unmeasured();
    let result = plant.cycle();
    expect(result.decisions[0]).toMatchObject({ action: "on", value: 10, changed: false });
    plant.surplus = 0;
    result = plant.cycle();
    expect(result.decisions[0]).toMatchObject({ action: "on", value: 6, changed: true });
    expect(result.decisions[0]?.reason.key).toBe("core.reason.circuitUnmeasured");
  });

  it("Kreis ohne Messung: Modus „An“ an der Wallbox erhöht den Strom nicht", () => {
    const car = { ...inBad(wallbox({}, { current: 8 })), mode: "on" as const, on: true };
    const plant = new Plant([car]);
    plant.headrooms = unmeasured();
    expect(plant.cycle().decisions[0]).toMatchObject({ action: "on", value: 8, changed: false });
  });

  it("Speicher ohne Messung: nichts wird eingeschaltet, Laufendes bleibt", () => {
    const plant = new Plant([plug("heizer", 1000), { ...plug("ofen", 500), on: true, load: 500 }]);
    plant.surplus = 5000;
    plant.batteryUnmeasured = true;
    const result = plant.run(10);
    expect(plant.get("heizer").on).toBe(false);
    expect(plant.get("ofen").on).toBe(true);
    expect(reasonOf(result, "heizer")).toBe("core.reason.batteryUnmeasured");
    expect(result.limiting).toEqual([]);
  });

  it("Grenze eines gemessenen Kreises gilt weiter: Laufendes darüber geht aus", () => {
    const path = ["bad", "keller"];
    const oven = { ...plug("ofen", 3000), on: true, load: 3000, path, mode: "on" as const };
    const plant = new Plant([oven]);
    const now = plant.clock.now();
    plant.headrooms = unmeasured().set("keller", { name: "Keller", w: 2000, a: Infinity });
    const result = plant.cycle();
    expect(result.decisions[0]).toMatchObject({ action: "off", changed: true });
    expect(result.decisions[0]?.reason).toEqual({
      key: "core.reason.circuitLimit",
      params: { circuit: "Keller" },
    });
    expect(result.timers.get("ofen")?.limitOffAt).toBe(now);
    expect(result.violations).toEqual([{ consumer: "ofen", node: "keller", mode: "on" }]);
    expect(result.limiting).toEqual(["keller"]);
  });

  it("Wallbox unter `minCurrent`: gemessener Kreis → Pause, Kreis ohne Messung → `minCurrent`", () => {
    const car = (path: string[]) => ({
      ...wallbox({}, { current: 10 }),
      ...{ on: true, load: 6900, path },
    });
    const rooms = (): Headrooms =>
      new Map([
        ["bad", { name: "Bad", w: Infinity, a: 4, unmeasured: true }],
        ["keller", { name: "Keller", w: Infinity, a: 4 }],
      ]);
    const paused = new Plant([car(["bad", "keller"])]);
    paused.headrooms = rooms();
    expect(paused.cycle().decisions[0]).toMatchObject({ action: "off", changed: true });
    const kept = new Plant([car(["bad"])]);
    kept.headrooms = rooms();
    expect(kept.cycle().decisions[0]).toMatchObject({ action: "on", value: 6 });
  });

  it("nicht erreichbar geht vor „ohne Messung“", () => {
    const plant = new Plant([{ ...inBad(plug("heizer", 1000)), reachable: false }]);
    plant.headrooms = unmeasured();
    expect(reasonOf(plant.cycle(), "heizer")).toBe("core.reason.unreachable");
  });
});

describe("allocate: Netztoleranz und Reserve", () => {
  it("`gridTolerance` hält einen laufenden Verbraucher bei kleinem Netzbezug", () => {
    const heater = { ...plug("heizer", 1000, { gridTolerance: 300, offDelay: 0 }), on: true };
    const plant = new Plant([{ ...heater, load: 1000 }]);
    plant.surplus = 800;
    plant.run(3);
    expect(plant.get("heizer").on).toBe(true);
    plant.surplus = 600;
    plant.run(3);
    expect(plant.get("heizer").on).toBe(false);
  });

  it("`reserve` mindert den Überschuss", () => {
    const plant = new Plant([plug("heizer", 1000, { onDelay: 0 })]);
    plant.surplus = 1200;
    plant.reserve = 300;
    const result = plant.run(3);
    expect(result.available).toBe(900);
    expect(plant.get("heizer").on).toBe(false);
    plant.reserve = 100;
    plant.run(3);
    expect(plant.get("heizer").on).toBe(true);
  });
});

describe("allocate: Rate des Ladestroms und Sperre der Phasen", () => {
  /** Laufende Wallbox mit 6 A auf 3 Phasen; Zeiten relativ zum Start der Uhr */
  function charging(timers: Partial<AllocConsumer["timers"]> = {}, directive?: ConsumerDirective) {
    const car = { ...wallbox({}, { current: 6 }), on: true, load: 6 * 690, directive };
    const plant = new Plant([car]);
    const start = plant.clock.now();
    const shifted = Object.entries(timers).map(([key, ms]) => [
      key,
      ms === null ? null : start + ms,
    ]);
    car.timers = { ...TIMERS, ...Object.fromEntries(shifted) };
    return plant;
  }
  const current = (plant: Plant) => plant.get("auto").charger?.current;

  it("der Strom steigt nicht innerhalb von 30 s, danach schon; das erste Senken wirkt sofort", () => {
    const plant = charging({ currentRaisedAt: 0 });
    plant.surplus = 10 * 690;
    plant.run(3);
    expect(current(plant)).toBe(6);
    plant.cycle();
    expect(current(plant)).toBe(10);
    expect(plant.get("auto").timers.currentRaisedAt).toBe(plant.clock.now() - 10_000);
    plant.surplus = 13 * 690;
    plant.cycle();
    expect(current(plant)).toBe(10);
    plant.surplus = 7 * 690;
    plant.cycle();
    expect(current(plant)).toBe(7);
  });

  /** Zyklen mit sinkendem Überschuss (1 A je Zyklus ab 16 A); liefert die Zeiten der Senkungen [s] */
  function lowering(plant: Plant, cycles: number): number[] {
    const start = plant.clock.now();
    const times: number[] = [];
    for (let i = 1; i <= cycles; i++) {
      plant.surplus = (16 - i) * 690;
      const now = plant.clock.now();
      if (plant.cycle().decisions[0]?.changed) times.push((now - start) / 1000);
    }
    return times;
  }

  /** Laufende Wallbox mit 16 A auf 3 Phasen */
  function fullPower(tick: number) {
    const plant = charging();
    const car = plant.get("auto");
    if (car.charger) car.charger.current = 16;
    car.load = 16 * 690;
    plant.tick = tick;
    return plant;
  }

  it("Takt 2 s, Überschuss sinkt laufend: ein neuer Strom je 10 s", () => {
    const plant = fullPower(2000);
    expect(lowering(plant, 10)).toEqual([0, 10]);
    expect(current(plant)).toBe(10);
  });

  it("Takt 9,5 s: der Strom sinkt in jedem Zyklus", () => {
    expect(lowering(fullPower(9500), 5)).toEqual([0, 9.5, 19, 28.5, 38]);
  });

  it("weniger Spielraum im Kreis oder weniger Höchstleistung senkt sofort", () => {
    const plant = fullPower(2000);
    plant.surplus = 15 * 690;
    plant.cycle();
    expect(current(plant)).toBe(15);
    plant.get("auto").path = ["keller"];
    plant.surplus = 8 * 690;
    plant.headrooms = new Map([["keller", { name: "Keller", w: Infinity, a: 12 }]]);
    plant.cycle();
    expect(current(plant)).toBe(12);
    const car = plant.get("auto");
    car.params = { ...car.params, maxPower: 10 * 690 };
    plant.cycle();
    expect(current(plant)).toBe(10);
  });

  it("ohne frühere Erhöhung steigt der Strom sofort", () => {
    const plant = charging();
    plant.surplus = 12 * 690;
    plant.cycle();
    expect(current(plant)).toBe(12);
  });

  it("`min-power` mit Überschuss steigt nicht innerhalb von 30 s, der Mindestwert gilt sofort", () => {
    const minPower = { kind: "min-power" as const, value: 8 * 690, reason: { key: "x" } };
    const plant = charging({ currentRaisedAt: 0 }, minPower);
    plant.surplus = 14 * 690;
    plant.cycle();
    expect(current(plant)).toBe(8);
    plant.run(2);
    expect(current(plant)).toBe(8);
    plant.cycle();
    expect(current(plant)).toBe(14);
  });

  it("`force-on` ist von der Rate ausgenommen", () => {
    const forceOn = { kind: "force-on" as const, reason: { key: "x" } };
    const plant = charging({ currentRaisedAt: 0 }, forceOn);
    plant.cycle();
    expect(current(plant)).toBe(16);
  });

  it("`phaseBlockedUntil` verhindert einen Phasenwechsel bis zum Ablauf", () => {
    const plant = charging({ phaseBlockedUntil: 20_000 });
    const car = plant.get("auto");
    car.params = { ...car.params, phaseSwitch: "1" };
    if (car.charger) car.charger.switchable = true;
    plant.surplus = 6 * 690;
    expect(plant.cycle().decisions[0]?.phases).toBeUndefined();
    expect(plant.cycle().decisions[0]?.phases).toBeUndefined();
    expect(plant.cycle().decisions[0]?.phases).toBe(1);
  });
});

describe("allocate: Höchstleistung unter der kleinsten Ladeleistung", () => {
  const BLOCKED = {
    key: "core.reason.chargerBelowMinimum",
    params: { maxPower: 3000, minPower: 4140 },
  };
  /** Laufende Wallbox mit 6 A dreiphasig und `maxPower` 3000 W */
  const limited = (switchable: boolean, extra: Partial<AllocConsumer> = {}): AllocConsumer => ({
    ...wallbox({ maxPower: 3000 }, { switchable }),
    ...{ on: true, load: 4140, ...extra },
  });

  for (const extra of [
    { mode: "smart" as const },
    { mode: "on" as const },
    { directive: { kind: "force-on" as const, reason: { key: "x" } } },
  ]) {
    it(`dreiphasig ohne Umschaltung: aus (${JSON.stringify(extra)})`, () => {
      const plant = new Plant([limited(false, extra)]);
      plant.surplus = 20_000;
      const [decision] = plant.cycle().decisions;
      expect(decision).toMatchObject({ action: "off", changed: true, reason: BLOCKED });
    });
  }

  it("Kreis ohne Messung: ebenfalls aus", () => {
    const plant = new Plant([limited(true, { path: ["bad"] })]);
    plant.headrooms = new Map([["bad", { name: "Bad", w: Infinity, a: 32, unmeasured: true }]]);
    expect(plant.cycle().decisions[0]).toMatchObject({ action: "off", reason: BLOCKED });
  });

  it("umschaltbar: nach der Sperrzeit eine Phase, mit genug Überschuss oder ohne", () => {
    const plant = new Plant([limited(true)]);
    plant.run(6); // bis 50 s
    expect(plant.get("auto").charger?.phases).toBe(3);
    expect(plant.get("auto").on).toBe(false);
    expect(plant.cycle().decisions[0]).toMatchObject({ phases: 1 });
    expect(plant.get("auto").charger?.phases).toBe(1);
  });

  it("umschaltbar mit `min-power`: erst eine Phase, dann gilt die Vorgabe", () => {
    const directive = { kind: "min-power" as const, value: 2000, reason: { key: "x" } };
    const plant = new Plant([limited(true, { directive })]);
    const reasons = plant.run(6).decisions[0]?.reason;
    expect(reasons).toEqual(BLOCKED);
    plant.run(2);
    const [decision] = plant.run(10).decisions;
    expect(plant.get("auto").charger?.phases).toBe(1);
    expect(decision).toMatchObject({ action: "on", value: 9, reason: { key: "x" } });
  });

  it("`chargerBounds`: 0 W, solange sie blockiert ist, sonst höchstens `maxPower`", () => {
    expect(chargerBounds(limited(true))).toEqual({ phases: 3, minPower: 4140, maxPower: 0 });
    const single = wallbox({ maxPower: 3000 }, { phases: 1 });
    expect(chargerBounds(single)).toEqual({ phases: 1, minPower: 1380, maxPower: 2990 });
  });
});

describe("switchOnThresholdOf", () => {
  it("Schalter: Nennleistung × Sonnenanteil, sonst gelernte Leistung, ohne beides null", () => {
    expect(switchOnThresholdOf(plug("a", 1500, { sunShare: 80 }))).toBe(1200);
    const learned = { ...plug("b", 0, { nominalPower: null, sunShare: 50 }), learnedPower: 640 };
    expect(switchOnThresholdOf(learned)).toBe(320);
    expect(switchOnThresholdOf(plug("c", 0, { nominalPower: null }))).toBeNull();
  });

  it("Wallbox: max(minCurrent × 230 V × Phasen, minPower) × Sonnenanteil", () => {
    expect(switchOnThresholdOf(wallbox({ sunShare: 50 }))).toBe(2070);
    expect(switchOnThresholdOf(wallbox({ minPower: 5000 }))).toBe(5000);
    expect(switchOnThresholdOf(wallbox({}, { phases: 1, minCurrent: 8 }))).toBe(1840);
    const switchable = (phaseSwitch: "auto" | "1" | "3", phases: number) =>
      switchOnThresholdOf(wallbox({ phaseSwitch }, { switchable: true, phases }));
    expect([switchable("auto", 3), switchable("1", 3), switchable("3", 1)]).toEqual([
      1380, 1380, 4140,
    ]);
  });

  it("nennt Bedarf, Sonnenanteil und Herkunft für den Ausblick", () => {
    expect(outlookThreshold(plug("a", 1500, { sunShare: 80 }))).toEqual({
      ...{ watts: 1200, need: 1500, sunShare: 80, basis: "nominal" },
    });
    const learned = { ...plug("b", 0, { nominalPower: null }), learnedPower: 640 };
    expect(outlookThreshold(learned)).toMatchObject({ need: 640, basis: "learned" });
    expect(outlookThreshold(plug("c", 0, { nominalPower: null }))).toEqual({
      ...{ watts: null, need: null, sunShare: 100, basis: null },
    });
    expect(outlookThreshold(wallbox())).toMatchObject({ watts: 4140, basis: "charger" });
  });
});

describe("allocate: Wallbox, die nicht lädt, und unbekannter Bedarf an einer Grenze", () => {
  const room = (a: number): Headrooms => new Map([["netz", { name: "Netz", w: Infinity, a }]]);
  const unknown = (change: Partial<AllocConsumer> = {}): AllocConsumer => ({
    ...plug("baum", 0, { nominalPower: null }),
    ...{ mode: "on", path: ["netz"], ...change },
  });
  const box = (status: string, change: Partial<AllocConsumer> = {}): AllocConsumer => ({
    ...wallbox({}, { status, current: 16 }),
    ...{ on: true, load: 0, path: ["netz"], ...change },
  });
  const tree = { on: true, load: 5 };
  const second = (consumers: AllocConsumer[], a: number) => {
    const plant = new Plant(consumers);
    plant.headrooms = room(a);
    return plant.cycle().decisions[1];
  };

  it.each<[string, string, Partial<AllocConsumer>]>([
    ["idle", "Smart", {}],
    ["idle", "„An“", { mode: "on" }],
    ["complete", "Smart", {}],
    ["complete", "„An“", { mode: "on" }],
  ])("Status %s, %s: die Wallbox belegt nichts, der Nächste bleibt an", (status, _mode, change) => {
    expect(second([box(status, change), unknown(tree)], 14)).toMatchObject({ action: "on" });
  });

  it.each(["idle", "complete"])(
    "Status %s, nicht erreichbar: ihr Strom bleibt belegt",
    (status) => {
      const lost = box(status, { reachable: false });
      expect(second([lost, unknown(tree)], 14)).toMatchObject({ action: "off" });
    },
  );

  it("mit Auto bleibt ihr Strom belegt", () => {
    const charging = box("charging", { mode: "on", load: 11_040 });
    expect(second([charging, unknown({ on: true, load: 460 })], 17)).toMatchObject({
      ...{ action: "off", reason: { key: "core.reason.circuitLimit" } },
    });
  });

  it.each<[string, Partial<AllocConsumer>]>([
    ["„An“", {}],
    ["`force-on`", { mode: "smart", directive: { kind: "force-on", reason: { key: "x" } } }],
  ])("%s, Bedarf unbekannt: aus über der Grenze, an mit Spielraum", (_name, change) => {
    const plant = new Plant([unknown(change)]);
    plant.headrooms = room(-0.1);
    expect(plant.cycle().decisions[0]).toMatchObject({
      ...{ action: "off", changed: false, reason: { key: "core.reason.circuitLimit" } },
    });
    plant.headrooms = room(0.1);
    expect(plant.cycle().decisions[0]).toMatchObject({ action: "on", changed: true });
  });
});

describe("allocate: Sperre nach einer Abschaltung an der Grenze (LIMIT_OFF_MS)", () => {
  const cheap = { key: "strategy-tariff.reason.cheapSlot" };
  const room = (a: number): Headrooms => new Map([["kreis", { name: "Keller", w: Infinity, a }]]);
  const fast = { onDelay: 0, offDelay: 0 };
  const held = { key: "core.reason.circuitLimitHold", params: { circuit: "Keller", seconds: 290 } };

  /** Laufender Verbraucher mit 8 A; erst reicht der Spielraum nicht, danach wieder */
  function exceeded(change: Partial<AllocConsumer>, box = false) {
    const base = box ? wallbox(fast) : plug("pumpe", 1840, fast);
    const load = box ? 4140 : 1840;
    const consumer = { ...base, path: ["kreis"], on: true, load, ...change };
    const plant = new Plant([consumer]);
    plant.surplus = 20_000;
    plant.headrooms = room(5);
    const over = plant.cycle();
    expect(over.decisions[0]).toMatchObject({ action: "off", changed: true });
    expect(over.decisions[0]?.reason.key).toBe("core.reason.circuitLimit");
    plant.headrooms = room(16);
    return { plant, consumer };
  }

  it.each<[string, Partial<AllocConsumer>, boolean]>([
    ["„An“", { mode: "on" }, false],
    ["Smart", {}, false],
    ["`force-on`", { directive: { kind: "force-on", reason: cheap } }, false],
    ["`min-power`", { directive: { kind: "min-power", value: 4140, reason: cheap } }, true],
  ])("%s wartet 5 min", (_name, change, box) => {
    const { plant } = exceeded(change, box);
    expect(plant.cycle().decisions[0]).toMatchObject({ action: "off", reason: held });
    plant.run(28); // 20 … 290 s
    expect(plant.consumers[0]?.on).toBe(false);
    expect(plant.cycle().decisions[0]).toMatchObject({ action: "on", changed: true });
  });

  it("ein längeres `minOffTime` geht vor", () => {
    const { plant, consumer } = exceeded({ mode: "on" });
    consumer.params = { ...consumer.params, minOffTime: 600 };
    plant.run(59);
    expect(consumer.on).toBe(false);
    plant.cycle();
    expect(consumer.on).toBe(true);
  });

  it("am Gerät von Hand Eingeschaltetes bleibt an, solange die Grenze passt", () => {
    const { plant, consumer } = exceeded({ mode: "on" });
    Object.assign(consumer, { on: true, load: 1840 });
    expect(plant.cycle().decisions[0]).toMatchObject({ action: "on", changed: false });
    plant.headrooms = room(5);
    expect(plant.cycle().decisions[0]).toMatchObject({ action: "off", changed: true });
  });

  it("ein Verbraucher, der nie lief, bekommt keine Sperre", () => {
    const pump = { ...plug("pumpe", 1840), mode: "on" as const, path: ["kreis"] };
    const plant = new Plant([pump]);
    plant.headrooms = room(5);
    plant.cycle();
    expect(pump.timers.limitOffAt).toBeNull();
    plant.headrooms = room(16);
    expect(plant.cycle().decisions[0]?.action).toBe("on");
  });

  it("ohne Grenze auf dem Pfad gilt die Sperre als Sperrzeit weiter", () => {
    const { plant } = exceeded({ mode: "on" });
    plant.headrooms = new Map();
    expect(plant.cycle().decisions[0]?.reason).toEqual({
      ...{ key: "core.reason.minOffTime", params: { seconds: 290 } },
    });
  });

  it("die Grenze geht auch bei `force-off` über die Mindestlaufzeit", () => {
    const { consumer } = exceeded({
      ...{ timers: { ...TIMERS, since: new FakeClock().now() } },
      directive: { kind: "force-off", reason: cheap },
    });
    expect(consumer.on).toBe(false);
  });
});

describe("allocate beim Netzladen (withoutCharge)", () => {
  const PATH = { path: ["netz"] };
  const room = (w: number, a = Infinity): Headrooms => new Map([["netz", { name: "Netz", w, a }]]);
  const on = (consumer: AllocConsumer, load: number | null = null): AllocConsumer => ({
    ...{ ...consumer, ...PATH, mode: "on", on: true },
    load: load ?? consumer.params.nominalPower,
  });
  const off = (consumer: AllocConsumer, mode: AllocConsumer["mode"] = "on"): AllocConsumer => ({
    ...{ ...consumer, ...PATH, mode },
  });
  /** Spielraum mit der wirklichen Last und ohne das Netzladen */
  const run = (consumers: AllocConsumer[], real: Headrooms, without?: Headrooms, surplus = 0) =>
    allocate({
      ...{ now: 1_000_000, grid: -surplus, batteries: [], reserve: 0, consumers },
      ...{ headrooms: real, withoutCharge: without },
    });
  const actions = (result: ReturnType<typeof run>) => result.decisions.map((d) => d.action);

  it("laufende Verbraucher zählen gegen die Last ohne das Netzladen, auch nach einem Thermostat", () => {
    const consumers = [on(plug("boiler", 2000), 0), on(plug("ofen", 1000))];
    expect(actions(run(consumers, room(500)))).toEqual(["on", "off"]);
    const result = run(consumers, room(500), room(4500));
    expect(actions(result)).toEqual(["on", "on"]);
    expect(result.violations).toEqual([]);
    expect(result.headrooms.get("netz")?.w).toBe(-2500);
  });

  it("auch ohne das Netzladen überlastet: aus wie bisher", () => {
    const result = run([on(plug("ofen", 1000))], room(-3500), room(500));
    expect(actions(result)).toEqual(["off"]);
    expect(result.violations).toEqual([{ consumer: "ofen", node: "netz", mode: "on" }]);
  });

  it("Neues mit höherer Priorität nimmt einem laufenden den Platz nicht weg", () => {
    const fresh = off(plug("neu", 1000, { onDelay: 0 }), "smart");
    const consumers = [fresh, on(plug("ofen", 1000))];
    expect(actions(run(consumers, room(1500), room(5500), 5000))).toEqual(["off", "on"]);
    expect(actions(run(consumers, room(2000), room(6000), 5000))).toEqual(["on", "on"]);
  });

  it("eine laufende Wallbox behält ihren Strom; mehr gibt es nur unter der wirklichen Last", () => {
    const current = (real: number, without?: number) => {
      const box = on(wallbox({}, { current: 10, status: "charging" }), 6900);
      const limit = without === undefined ? undefined : room(Infinity, without);
      return run([box], room(Infinity, real), limit).decisions[0];
    };
    expect(current(4)).toMatchObject({ action: "off" });
    expect(current(4, 14)).toMatchObject({ action: "on", value: 10, changed: false });
    expect(current(12, 20)).toMatchObject({ action: "on", value: 12 });
    expect(current(4, 8)).toMatchObject({ action: "on", value: 8 });
  });

  it("yields nur, wenn der Verbraucher ohne das Netzladen sofort anginge", () => {
    const yields = (consumer: AllocConsumer, without = 2000) =>
      run([consumer], room(500), room(without)).violations.map((each) => each.yields === true);
    const ofen = off(plug("ofen", 1000));
    expect(yields(ofen)).toEqual([true]);
    expect(yields(ofen, 900)).toEqual([false]);
    expect(yields({ ...ofen, timers: { ...TIMERS, limitOffAt: 900_000 } })).toEqual([false]);
    expect(yields({ ...ofen, mode: "smart" })).toEqual([]);
    expect(yields(off(wallbox({}, { status: "idle" })), 9000)).toEqual([false]);
    expect(yields(off(wallbox()), 9000)).toEqual([true]);
  });
});
