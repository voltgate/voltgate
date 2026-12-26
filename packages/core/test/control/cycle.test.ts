import type { SiteNode } from "@voltgate/sdk/schema";
import { describe, expect, it } from "vitest";
import { allocate, type ConsumerParams } from "../../src/control/allocator.js";
import { initialState } from "../../src/control/consumer-state.js";
import type { ControlConsumer } from "../../src/control/consumers.js";
import {
  allocationConsumers,
  allocationInput,
  batteryOf,
  LAST_POWER_MS,
  cycleHeadrooms,
  type CycleState,
} from "../../src/control/cycle.js";
import type { NodeReadings, ProcessImage, Reading } from "../../src/control/process-image.js";

const NOW = 1_000_000;

const PARAMS: ConsumerParams = {
  ...{ nominalPower: 1000, sunShare: 100, gridTolerance: 0, onDelay: 0, offDelay: 0 },
  ...{ minRuntime: 0, minOffTime: 0, minPower: null, maxPower: null, safeState: "off" },
  ...{ onManual: "expire", expireAt: "00:00", phaseSwitch: "3", phaseSwitchDelay: 300 },
};

const at = (value: unknown, quality: Reading["quality"], age = 0): Reading => ({
  ...{ value, quality, ts: NOW - age },
});

function image(values: Record<string, Record<string, Reading>>): ProcessImage {
  const nodes = new Map<string, NodeReadings>();
  for (const [id, readings] of Object.entries(values))
    nodes.set(id, new Map(Object.entries(readings)));
  return { ts: NOW, nodes };
}

const STORAGE: SiteNode = {
  ...{ id: "akku", type: "storage", name: "Akku", parent: "netz", device: "ess" },
  ...{ capability: "battery@1", settings: { priorityUntilSoc: 50 } },
};

describe("batteryOf", () => {
  it("nutzt Werte mit `good`", () => {
    const img = image({
      akku: { "battery@1/power": at(-800, "good"), "battery@1/soc": at(60, "good") },
    });
    expect(batteryOf(STORAGE, img)).toEqual({ power: -800, soc: 60, priorityUntilSoc: 50 });
  });

  it("bis 60 s zählt der letzte Wert als Ersatz: Entladung zählt, Laden nicht", () => {
    const soc = at(60, "stale", LAST_POWER_MS);
    const discharging = image({
      akku: { "battery@1/power": at(1200, "stale", LAST_POWER_MS), "battery@1/soc": soc },
    });
    expect(batteryOf(STORAGE, discharging)).toMatchObject({ power: 1200, soc: 60 });
    const charging = image({
      akku: { "battery@1/power": at(-1500, "error", 10_000), "battery@1/soc": soc },
    });
    expect(batteryOf(STORAGE, charging)).toMatchObject({ power: 0, soc: 60 });
  });

  it("danach und ohne Wert ist der Speicher „ohne Messung“", () => {
    const old = image({
      akku: {
        "battery@1/power": at(1200, "stale", LAST_POWER_MS + 1),
        "battery@1/soc": at(60, "good"),
      },
    });
    expect(batteryOf(STORAGE, old)).toEqual({ unmeasured: true });
    expect(batteryOf(STORAGE, image({}))).toEqual({ unmeasured: true });
  });

  it("ein Speicher ohne `battery@1` zählt nicht", () => {
    const plain: SiteNode = { ...STORAGE, capability: undefined };
    expect(batteryOf(plain, image({}))).toBeNull();
  });
});

/** Netz (35 A) → Garage (Kreis, 10 A) → Wallbox */
const NODES: SiteNode[] = [
  {
    ...{ id: "netz", type: "grid", name: "Netz", parent: null, device: "zaehler" },
    ...{ capability: "meter.power@1", settings: { maxCurrent: 35 } },
  },
  { id: "garage", type: "circuit", name: "Garage", parent: "netz", settings: { maxCurrent: 10 } },
  {
    ...{ id: "wallbox", type: "consumer", name: "Wallbox", parent: "garage", device: "wb" },
    ...{ capability: "charger@1", settings: {} },
  },
  STORAGE,
];

function charger(): ControlConsumer {
  return {
    ...{ node: NODES[2], kind: "charger", mode: "smart", baseMode: "smart" },
    ...{ manual: null, params: PARAMS, priority: 1 },
  };
}

function cycleOf(readings: Record<string, Record<string, Reading>>): CycleState {
  const settings = { cycleInterval: 10, dryRun: false, reserve: 0, holdAfterStale: 60 };
  return { nodes: NODES, consumers: [charger()], settings, image: image(readings) };
}

/** Wallbox lädt mit 16 A auf 3 Phasen bei 5 kW Einspeisung; Netz und Speicher gut */
function charging(state: Reading["quality"]): Record<string, Record<string, Reading>> {
  return {
    netz: { "meter.power@1/power": at(-5000, "good") },
    akku: { "battery@1/power": at(0, "good"), "battery@1/soc": at(80, "good") },
    wallbox: {
      "charger@1/enabled": at(true, state),
      "charger@1/current": at(16, state),
      "charger@1/status": at("charging", state),
      "meter.power@1/power": at(11_040, state),
    },
  };
}

function decide(cycle: CycleState) {
  const states = new Map([["wallbox", { ...initialState(), on: true }]]);
  const consumers = allocationConsumers(cycle, states);
  return allocate(allocationInput(cycle, consumers, -5000)).decisions[0];
}

describe("allocationInput", () => {
  it("die Wallbox wird unter die Grenze geregelt, solange ihr Zustand `good` ist", () => {
    expect(decide(cycleOf(charging("good")))).toMatchObject({ action: "on", value: 10 });
  });

  it("eine Wallbox ohne guten Zustand bekommt keinen Befehl, auch über der Grenze", () => {
    const decision = decide(cycleOf(charging("stale")));
    expect(decision).toMatchObject({ action: "on", changed: false });
    expect(decision?.value).toBeUndefined();
    expect(decision?.reason.key).toBe("core.reason.unreachable");
  });

  it("eine Verbindung mit abweichender Kennung: eigene Begründung statt „nicht erreichbar“", () => {
    const cycle = { ...cycleOf(charging("error")), mismatched: new Set(["wb"]) };
    const decision = decide(cycle);
    expect(decision).toMatchObject({ action: "on", changed: false });
    expect(decision?.reason.key).toBe("core.reason.identityMismatch");
  });

  it("ein Speicher ohne Messung setzt `batteryUnmeasured`", () => {
    const readings = charging("good");
    readings.akku = {};
    const cycle = cycleOf(readings);
    const input = allocationInput(cycle, [], 0);
    expect(input).toMatchObject({ batteries: [], batteryUnmeasured: true });
  });

  it("Kreis ohne gültige Messung und Netzanschluss ohne guten Netzwert sind „ohne Messung“", () => {
    const metered = NODES.map((node) =>
      node.id === "garage" ? { ...node, device: "uv", capability: "meter.power@1" } : node,
    );
    const cycle = { ...cycleOf(charging("good")), nodes: metered };
    const missing = (state: CycleState, gridGood: boolean) =>
      [...cycleHeadrooms(state, [], gridGood)].filter(([, r]) => r.unmeasured).map(([id]) => id);
    expect(missing(cycle, true)).toEqual(["garage"]);
    expect(missing(cycleOf(charging("good")), true)).toEqual([]);
    const limited = NODES.map((node) =>
      node.type === "grid" ? { ...node, settings: { maxCurrent: 35 } } : node,
    );
    const grid = { ...cycleOf(charging("good")), nodes: limited };
    const { id } = limited.find((node) => node.type === "grid")!;
    expect(missing(grid, true)).toEqual([]);
    expect(missing(grid, false)).toEqual([id]);
  });
});

describe("allocationConsumers: aktuelle Last", () => {
  const plug: SiteNode = {
    ...{ id: "plug", type: "consumer", name: "Plug", parent: "netz", device: "plug" },
    ...{ capability: "switch@1", settings: {} },
  };
  /** Last der Steckdose mit Nennleistung 1000 W und gelernten 1500 W */
  function loadOf(
    readings: Record<string, Reading>,
    stateOn = true,
    learnedPower: number | null = 1500,
  ) {
    const consumer: ControlConsumer = { ...charger(), node: plug, kind: "switch" };
    const cycle = { ...cycleOf({ plug: readings }), consumers: [consumer] };
    const states = new Map([["plug", { ...initialState(), on: stateOn, learnedPower }]]);
    return allocationConsumers(cycle, states)[0]?.load;
  }
  const on = at(true, "good");
  const power = (value: number, quality: Reading["quality"], age = 0) => ({
    "switch@1/on": on,
    "meter.power@1/power": at(value, quality, age),
  });

  it("nur, wenn das Gerät selbst „an“ meldet", () => {
    expect(
      loadOf({ "switch@1/on": at(false, "good"), "meter.power@1/power": at(1, "good") }),
    ).toBeNull();
    expect(loadOf({}, true)).toBeNull();
  });

  it("guter Messwert, auch 0 W; sonst bis 60 s der letzte, danach der Bedarf", () => {
    expect(loadOf(power(0, "good"))).toBe(0);
    expect(loadOf(power(800, "good"))).toBe(800);
    expect(loadOf(power(800, "stale", LAST_POWER_MS))).toBe(800);
    expect(loadOf(power(800, "stale", LAST_POWER_MS + 1))).toBe(1500);
  });

  it("ohne Zähler der höhere Wert aus Nennleistung und gelernter Leistung", () => {
    expect(loadOf({ "switch@1/on": on })).toBe(1500);
    expect(loadOf({ "switch@1/on": on }, true, 400)).toBe(1000);
    expect(loadOf({ "switch@1/on": on }, true, null)).toBe(1000);
  });

  it("Wallbox ohne Zähler: ihr eingestellter Strom", () => {
    const readings = charging("good");
    delete readings.wallbox["meter.power@1/power"];
    const states = new Map([["wallbox", { ...initialState(), on: true }]]);
    expect(allocationConsumers(cycleOf(readings), states)[0]?.load).toBe(11_040);
  });
});
