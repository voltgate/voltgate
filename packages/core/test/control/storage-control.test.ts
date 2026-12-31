import type {
  AppliedDirective,
  BatteryMode,
  CommandBody,
  Quality,
  SiteNode,
} from "@voltgate/sdk/schema";
import { FakeClock, flushPromises } from "@voltgate/sdk/testing";
import { beforeEach, describe, expect, it } from "vitest";
import { BATTERY_SWITCH_INTERVAL_MS } from "../../src/control/battery.js";
import type { RunStates } from "../../src/control/battery-hold.js";
import type { CycleState } from "../../src/control/cycle.js";
import { CommandPreview } from "../../src/control/preview.js";
import { buildImage, readerOf } from "../../src/control/process-image.js";
import type { SafetyResult } from "../../src/control/safety.js";
import { StorageControl } from "../../src/control/storage-control.js";
import { CommandWriter } from "../../src/control/write.js";
import { createLogger } from "../../src/logger.js";
import { node } from "./plant.js";

const SPEICHER = node("speicher", "storage", null, { device: "ess", capability: "battery@1" });
const DEFAULTS = { cycleInterval: 10, reserve: 0, holdAfterStale: 60 };

/** Verteilung gilt, ohne Verbraucher */
const ACTIVE: SafetyResult = {
  ...{ available: 0, decisions: [], timers: new Map(), violations: [], limiting: [] },
  ...{ pause: null, safe: false, normalizeAll: false, active: true },
};

let clock: FakeClock;
let nodes: SiteNode[];
let lines: string[];
/** Vom Speicher gemeldeter Modus; Befehle übernimmt er */
let mode: BatteryMode;
/** Ladestand [%] und seine Qualität; der Speicher meldet 10 % Entladegrenze */
let soc: number;
let socQuality: Quality;
/** Laufzustand der Verbraucher */
let runs: RunStates;
let sent: { at: number; mode: unknown; source: string }[];
/** Antwort des Geräts (Standard: sofort bestätigt) */
let answer: () => Promise<void>;
/** Speicher mit aktiver Strategie */
let targets: Set<string>;
let storages: StorageControl;

beforeEach(() => {
  targets = new Set(["speicher"]);
  clock = new FakeClock();
  nodes = [SPEICHER];
  lines = [];
  mode = "normal";
  soc = 60;
  socQuality = "good";
  runs = new Map();
  sent = [];
  answer = () => Promise.resolve();
  storages = create();
});

/** Datenpunkte des Speichers: gemeldeter Modus, Ladestand und Entladegrenze */
const datapoints = {
  entries: ({ capability = "" }: { capability?: string }) => {
    const entry = (key: string, value: unknown, quality: Quality = "good") => ({
      ...{ device: "ess", capability, key, value, ts: clock.now(), quality },
    });
    if (capability === "battery.control@1") return [entry("mode", mode)];
    if (capability !== "battery@1") return [];
    return [entry("soc", soc, socQuality), entry("reserveSoc", 10)];
  },
} as never;

async function command(_device: string, body: CommandBody, options = { source: "control" }) {
  sent.push({ at: clock.now(), mode: body.args.mode, source: options.source });
  await answer();
  mode = body.args.mode as BatteryMode;
}

function create(): StorageControl {
  const add = (line: string) => void lines.push(line);
  const sink = { out: add, err: add };
  const logger = createLogger({ level: "info", now: () => clock.now(), sink });
  const deps = { clock, entries: readerOf({ datapoints }), onPhaseAbort: () => undefined };
  const writer = new CommandWriter((device, body) => command(device, body), logger, deps);
  const preview = new CommandPreview(logger, () => false);
  const strategies = { collect: () => Promise.resolve([]), storageTargets: () => targets };
  const devices = { command, datapoints } as never;
  return new StorageControl({ devices, writer, preview, clock, logger, strategies });
}

function cycleOf(dryRun = false): CycleState {
  const image = buildImage(nodes, readerOf({ datapoints }), clock.now());
  return { nodes, consumers: [], settings: { ...DEFAULTS, dryRun }, image };
}

const wish = (value: BatteryMode): AppliedDirective => ({
  ...{ target: "speicher", kind: "battery-mode", value, until: Number.MAX_SAFE_INTEGER },
  ...{ reason: { key: "x" }, addon: "test", strategy: "laden", name: "x" },
});

/** Ein Zyklus wie in der Regelung; `null` ohne Vorgabe */
async function run(value: BatteryMode | null, dryRun = false, result = ACTIVE) {
  const cycle = cycleOf(dryRun);
  const directives = value ? [wish(value)] : [];
  const decided = storages.decide({ cycle, directives, result, runs });
  storages.forget(nodes);
  storages.apply(decided.batteries, dryRun);
  if (dryRun) {
    storages.previewCommands(cycle, result, decided);
    storages.normalizeForDryRun(nodes);
  } else {
    storages.cancelNormalize();
    storages.write(cycle, result, decided);
  }
  await flushPromises();
  return decided;
}

const modes = () => sent.map((each) => each.mode);
const logged = (msg: string) => lines.filter((line) => line.includes(`msg="${msg}"`));

describe("StorageControl: Mindestabstand", () => {
  it("ein anderer Modus wartet 60 s", async () => {
    await run("hold");
    clock.advance(BATTERY_SWITCH_INTERVAL_MS - 1);
    const { batteries } = await run("normal");
    expect(batteries[0]?.reason.key).toBe("core.reason.batteryModeHeld");
    expect(modes()).toEqual(["hold"]);
    clock.advance(1);
    await run("normal");
    expect(modes()).toEqual(["hold", "normal"]);
  });

  it("„charge“ endet sofort", async () => {
    await run("charge");
    clock.advance(1000);
    await run("normal");
    expect(modes()).toEqual(["charge", "normal"]);
  });

  it("ohne Ziel geht der Speicher nach dem Mindestabstand auf normal, im sicheren Zustand sofort", async () => {
    await run("hold");
    targets = new Set();
    clock.advance(1000);
    expect(await run(null)).toMatchObject({ batteries: [], managed: new Set() });
    expect(modes()).toEqual(["hold"]);
    await run(null, false, { ...ACTIVE, active: false, safe: true, normalizeAll: true });
    expect(modes()).toEqual(["hold", "normal"]);
    expect(logged("battery set to normal")[0]).toContain("cause=safe");
  });

  it("vergisst entfernte Speicher", async () => {
    await run("hold");
    expect([...storages["lastModeChange"].keys()]).toEqual(["speicher"]);
    storages.forget([]);
    expect(storages["lastModeChange"].size).toBe(0);
    await run("normal");
    expect(modes()).toEqual(["hold", "normal"]);
  });
});

describe("StorageControl: Vorgabe fehlt", () => {
  it("hält den Modus und loggt das einmal je Beginn", async () => {
    await run("hold");
    for (let i = 0; i < 3; i++) {
      clock.advance(10_000);
      expect((await run(null)).batteries[0]).toMatchObject({ mode: "hold", changed: false });
    }
    expect(logged("battery mode kept")).toHaveLength(1);
    await run("hold");
    clock.advance(10_000);
    await run(null);
    expect(logged("battery mode kept")).toHaveLength(2);
  });

  it("die Haltezeit zählt auch in Zyklen ohne Verteilung weiter", async () => {
    await run("hold");
    clock.advance(40_000);
    await run("hold", false, { ...ACTIVE, active: false });
    clock.advance(40_000);
    expect((await run(null)).batteries[0]).toMatchObject({ mode: "hold" });
    clock.advance(20_000);
    expect((await run(null)).batteries[0]).toMatchObject({ mode: "normal" });
  });
});

describe("StorageControl: Schattenbetrieb", () => {
  it("loggt den Befehl, statt ihn zu senden, und führt den Modus nach", async () => {
    expect((await run("hold", true)).batteries[0]).toMatchObject({ mode: "hold", changed: true });
    clock.advance(10_000);
    expect((await run("hold", true)).batteries[0]).toMatchObject({ mode: "hold", changed: false });
    expect(sent).toEqual([]);
    expect(logged("command skipped")).toHaveLength(1);
  });

  it("holt normal nach, wenn beim Wechsel noch ein Befehl offen ist", async () => {
    let confirm = () => undefined as void;
    answer = () => new Promise((resolve) => (confirm = resolve));
    mode = "charge";
    await run("hold");
    storages.requestNormalize();
    await run("hold", true);
    expect(modes()).toEqual(["hold"]);
    answer = () => Promise.resolve();
    confirm();
    await flushPromises();
    await run("hold", true);
    await run("hold", true);
    expect(modes()).toEqual(["hold", "normal"]);
  });

  it("verwirft den offenen Wunsch, sobald die Regelung wieder sendet", async () => {
    storages.requestNormalize();
    await run("hold");
    await run("hold", true);
    expect(modes()).toEqual(["hold"]);
  });
});

describe("StorageControl: Reserve aus dem Netz halten", () => {
  const WAITING: SafetyResult = { ...ACTIVE, active: false };
  const settings = { keepReserve: true, holdWhile: ["wallbox"] };

  beforeEach(() => {
    targets = new Set();
    nodes = [{ ...SPEICHER, settings }];
    soc = 7;
  });

  /** Nächster Zyklus nach 10 s */
  async function next(...args: Parameters<typeof run>) {
    clock.advance(10_000);
    return run(...args);
  }

  it("lädt ohne Strategie bis zur Reserve, danach genau ein normal", async () => {
    expect((await run(null)).batteries[0]).toMatchObject({
      ...{ mode: "charge", changed: true },
      reason: { key: "core.reason.batteryReserveRefill", params: { soc: 7, reserve: 10 } },
    });
    soc = 9.5;
    await next(null);
    soc = 10.9;
    for (let i = 0; i < 10; i++) await next(null);
    expect(modes()).toEqual(["charge", "normal"]);
    expect(logged("battery mode")[0]).toContain("reason=core.reason.batteryReserveRefill");
  });

  it("sendet im Schattenbetrieb nichts und loggt den Befehl", async () => {
    await run(null, true);
    await next(null, true);
    expect(sent).toEqual([]);
    expect(logged("command skipped")).toEqual([expect.stringContaining("mode=charge")]);
  });

  it("geht im sicheren Zustand auf normal", async () => {
    await run(null);
    await next(null, false, { ...WAITING, safe: true, normalizeAll: true });
    expect(modes()).toEqual(["charge", "normal"]);
    expect(logged("battery set to normal")[0]).toContain("cause=safe");
  });

  it("läuft ohne gültige Verteilung weiter, beginnt dann aber nicht", async () => {
    await run(null, false, WAITING);
    expect(modes()).toEqual([]);
    targets = new Set(["speicher"]);
    await next("normal");
    await next(null, false, WAITING);
    expect(modes()).toEqual(["charge"]);
  });

  it.each<[string, () => void]>([
    ["Reserve erreicht", () => (soc = 10)],
    ["Halten beginnt", () => (runs = new Map([["wallbox", "running"]]))],
    ["Ladestand veraltet", () => (socQuality = "stale")],
  ])("%s ohne gültige Verteilung: sofort normal trotz Strategie-Ziel", async (_name, change) => {
    targets = new Set(["speicher"]);
    await run("normal");
    change();
    await next(null, false, WAITING);
    await next(null, false, WAITING);
    expect(modes()).toEqual(["charge", "normal"]);
  });

  it("charge einer Strategie bleibt ohne gültige Verteilung stehen", async () => {
    targets = new Set(["speicher"]);
    await run("charge");
    soc = 10;
    await next(null, false, WAITING);
    expect(modes()).toEqual(["charge"]);
  });

  it("übernimmt eine Strategie das Laden, gilt wieder die Haltezeit", async () => {
    targets = new Set(["speicher"]);
    await run("normal");
    await next("charge");
    soc = 12;
    expect((await next(null)).batteries[0]).toMatchObject({
      ...{ mode: "charge", reason: { key: "core.reason.batteryDirectiveMissing" } },
    });
    expect(modes()).toEqual(["charge"]);
  });

  it("vergisst entfernte Speicher", async () => {
    await run(null);
    expect([...storages["refillCharge"]]).toEqual(["speicher"]);
    storages.forget([]);
    expect(storages["refillCharge"].size).toBe(0);
  });
});

describe("StorageControl: Beenden", () => {
  it("setzt nur Speicher mit anderem Modus auf normal", async () => {
    await storages.shutdown(nodes, 1000);
    expect(sent).toEqual([]);
    mode = "hold";
    await storages.shutdown(nodes, 1000);
    expect(sent).toMatchObject([{ mode: "normal", source: "shutdown" }]);
    expect(logged("control shutdown").map((line) => line.split("batteries=")[1])).toEqual([
      "0",
      "1",
    ]);
  });

  it("loggt einen Fehler und wirft ihn nicht weiter", async () => {
    mode = "hold";
    answer = () => Promise.reject(new Error("offline"));
    await storages.shutdown(nodes, 1000);
    expect(logged("control shutdown unconfirmed")).toEqual([
      expect.stringContaining("node=speicher error=offline"),
    ]);
  });

  it("wartet höchstens bis zum Timeout", async () => {
    mode = "hold";
    answer = () => new Promise(() => undefined);
    const done = storages.shutdown(nodes, 1000);
    await clock.advanceAsync(1000);
    await done;
    expect(logged("control shutdown unconfirmed")).toEqual([
      expect.stringContaining("error=timeout"),
    ]);
  });
});
