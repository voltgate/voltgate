import type {
  CommandBody,
  DatapointEntry,
  Decision,
  Quality,
  SiteNode,
} from "@voltgate/sdk/schema";
import { FakeClock, flushPromises } from "@voltgate/sdk/testing";
import { describe, expect, it, vi } from "vitest";
import type { ControlConsumer } from "../../src/control/consumers.js";
import { paramsOf } from "../../src/control/consumers.js";
import { handleManual, nextExpiry } from "../../src/control/manual-override.js";
import type { ProcessImage, Reading } from "../../src/control/process-image.js";
import {
  CommandWriter,
  NORMALIZE_RETRY_MS,
  PHASE_IDLE_TIMEOUT_MS,
  PHASE_SETTLE_MS,
  stepsFor,
  type Step,
} from "../../src/control/write.js";
import { createLogger } from "../../src/logger.js";

const node: SiteNode = {
  id: "wallbox",
  type: "consumer",
  name: "Wallbox",
  parent: "netz",
  device: "wb",
  capability: "charger@1",
  settings: {},
};

const consumer: ControlConsumer = {
  node,
  kind: "charger",
  mode: "smart",
  baseMode: "smart",
  manual: null,
  params: paramsOf({}, "charger"),
  priority: 1,
};

function image(values: Record<string, unknown>): ProcessImage {
  const readings = new Map<string, Reading>(
    Object.entries(values).map(([key, value]) => [key, { value, quality: "good", ts: 0 }]),
  );
  return { ts: 0, nodes: new Map([["wallbox", readings]]) };
}

/** Schritte als lesbare Liste: Befehlsname mit Argumenten, `waitIdle` bzw. `delay` mit Zeit */
const describeSteps = (steps: Step[]) =>
  steps.map((step) =>
    "command" in step
      ? [step.command.name, step.command.args]
      : "waitIdle" in step
        ? ["waitIdle", step.waitIdle.timeoutMs]
        : ["delay", step.delay.ms],
  );

describe("stepsFor (Wallbox)", () => {
  const phaseSwitch = (action: "on" | "off") => ({
    ...{ consumer: "wallbox", action, value: 13, phases: 1 as const },
    ...{ changed: true, reason: { key: "core.reason.phaseSwitch" } },
  });

  it("Phasenwechsel: pausieren, auf stromlos warten, umschalten, Pause; ohne Strom und Freigabe", () => {
    const charging = image({
      "charger@1/enabled": true,
      "charger@1/current": 6,
      "charger.phases@1/phases": 3,
    });
    expect(describeSteps(stepsFor(phaseSwitch("on"), consumer, charging))).toEqual([
      ["enable", { enabled: false }],
      ["waitIdle", PHASE_IDLE_TIMEOUT_MS],
      ["setPhases", { phases: 1 }],
      ["delay", PHASE_SETTLE_MS],
    ]);
  });

  it("eine schon pausierte Wallbox wartet trotzdem auf stromlos", () => {
    const paused = image({ "charger@1/enabled": false, "charger.phases@1/phases": 3 });
    expect(describeSteps(stepsFor(phaseSwitch("off"), consumer, paused))).toEqual([
      ["waitIdle", PHASE_IDLE_TIMEOUT_MS],
      ["setPhases", { phases: 1 }],
      ["delay", PHASE_SETTLE_MS],
    ]);
  });

  it("ohne Phasenwechsel: Strom und Freigabe wie bisher", () => {
    const idle = image({ "charger@1/enabled": false, "charger@1/current": 6 });
    const decision = { ...phaseSwitch("on"), phases: undefined };
    expect(describeSteps(stepsFor(decision, consumer, idle))).toEqual([
      ["setCurrent", { current: 13 }],
      ["enable", { enabled: true }],
    ]);
  });
});

describe("Handschaltung", () => {
  it("expire endet um expireAt (Ortszeit) bzw. beim Gegenzustand", () => {
    const now = Date.parse("2026-06-21T22:30:00+02:00");
    const timezone = "Europe/Berlin";
    expect(nextExpiry(now, "00:00", timezone)).toBe(Date.parse("2026-06-22T00:00:00+02:00"));
    expect(nextExpiry(now, "23:00", timezone)).toBe(Date.parse("2026-06-21T23:00:00+02:00"));
    const input = { policy: "expire" as const, on: true, now, expireAt: "00:00", timezone };
    const set = handleManual({ ...input, current: null });
    expect(set).toMatchObject({ kind: "set", override: { mode: "on" } });
    const current = { mode: "on" as const, since: now, until: null };
    expect(handleManual({ ...input, on: false, current })).toEqual({ kind: "clear" });
  });

  it("rechnet expireAt in der Zeitzone des Hauses", () => {
    const now = Date.parse("2026-06-21T20:30:00Z");
    const until = (time: string, timezone: string) =>
      new Date(nextExpiry(now, time, timezone)).toISOString().slice(0, 16);
    expect(until("18:00", "America/New_York")).toBe("2026-06-21T22:00");
    expect(until("18:00", "Europe/Berlin")).toBe("2026-06-22T16:00");
    // Genau jetzt: erst morgen
    expect(until("16:30", "America/New_York")).toBe("2026-06-22T20:30");
    expect(until("22:30", "Europe/Berlin")).toBe("2026-06-22T20:30");
  });

  it.each([
    ["Europe/Berlin", "2027-03-28T01:00+01:00", "02:30", "2027-03-28T03:30+02:00"],
    ["Europe/Berlin", "2027-03-27T22:00+01:00", "06:00", "2027-03-28T06:00+02:00"],
    ["Europe/Berlin", "2027-10-30T22:00+02:00", "06:00", "2027-10-31T06:00+01:00"],
    ["America/New_York", "2027-03-14T01:00-05:00", "02:30", "2027-03-14T03:30-04:00"],
    ["America/New_York", "2027-03-13T22:00-05:00", "06:00", "2027-03-14T06:00-04:00"],
    ["America/New_York", "2027-11-06T22:00-04:00", "06:00", "2027-11-07T06:00-05:00"],
  ])("%s, Zeitumstellung: ab %s bis %s", (timezone, from, time, expected) => {
    expect(nextExpiry(Date.parse(from), time, timezone)).toBe(Date.parse(expected));
  });

  it("Wallboxen behalten die Handschaltung, andere bis expireAt", () => {
    expect(paramsOf({}, "charger").onManual).toBe("keep");
    expect(paramsOf({}, "switch").onManual).toBe("expire");
  });
});

const STORAGE: SiteNode = {
  ...{ id: "speicher", type: "storage", name: "Speicher", parent: "netz", settings: {} },
  ...{ device: "ess", capability: "battery@1" },
};

function batteryImage(mode: string, ts: number): ProcessImage {
  const readings = new Map<string, Reading>([
    ["battery.control@1/mode", { value: mode, quality: "good", ts }],
  ]);
  return { ts, nodes: new Map([["speicher", readings]]) };
}

/** Writer mit steuerbaren Befehlen: jeder Befehl wartet, bis der Test ihn auflöst */
function writer() {
  const lines: string[] = [];
  const logger = createLogger({
    level: "info",
    now: () => 0,
    sink: { out: (l) => void lines.push(l), err: (l) => void lines.push(l) },
  });
  const open: { resolve: () => void; reject: (err: Error) => void }[] = [];
  const execute = vi.fn(
    (_device: string, _body: CommandBody) =>
      new Promise<unknown>((resolve, reject) => {
        open.push({ resolve: () => resolve({ confirmed: true }), reject });
      }),
  );
  const flush = () => new Promise((resolve) => setImmediate(resolve));
  const clock = new FakeClock();
  /** Werte der Geräte nach `<gerät>/<capability>`, ohne Angabe in `meta` gerade gemeldet und `good` */
  const values = new Map<string, Record<string, unknown>>();
  const meta: { ts?: number; quality?: Quality } = {};
  const entries = (device: string, capability: string): DatapointEntry[] =>
    Object.entries(values.get(`${device}/${capability}`) ?? {}).map(([key, value]) => ({
      ...{ device, capability, key, value },
      ...{ ts: meta.ts ?? clock.now(), quality: meta.quality ?? "good" },
    }));
  const onPhaseAbort = vi.fn();
  const deps = { clock, entries, onPhaseAbort };
  const w = new CommandWriter(execute, logger, deps);
  return { writer: w, execute, open, lines, flush, clock, values, meta, onPhaseAbort };
}

describe("CommandWriter: Speicher auf normal", () => {
  const options = { cause: "untargeted" };

  it("sendet kein zweites setMode, solange ein Befehl offen ist", async () => {
    const { writer: w, execute, open, flush } = writer();
    expect(w.normalizeBatteries([STORAGE], batteryImage("charge", 0), options)).toEqual({
      ...{ sent: ["speicher"], waiting: [] },
    });
    expect(w.normalizeBatteries([STORAGE], batteryImage("charge", 10_000), options)).toEqual({
      ...{ sent: [], waiting: ["speicher"] },
    });
    expect(execute).toHaveBeenCalledTimes(1);
    open[0]?.resolve();
    await flush();
    // Bestätigt, aber das Gerät meldet noch `charge`: nächster Versuch sofort
    w.normalizeBatteries([STORAGE], batteryImage("charge", 20_000), options);
    expect(execute).toHaveBeenCalledTimes(2);
  });

  it("versucht es nach einem Fehler erst nach 60 s wieder", async () => {
    const { writer: w, execute, open, lines, flush } = writer();
    w.normalizeBatteries([STORAGE], batteryImage("hold", 0), options);
    open[0]?.reject(new Error("unbestätigt"));
    await flush();
    w.normalizeBatteries([STORAGE], batteryImage("hold", NORMALIZE_RETRY_MS - 1), options);
    expect(execute).toHaveBeenCalledTimes(1);
    w.normalizeBatteries([STORAGE], batteryImage("hold", NORMALIZE_RETRY_MS), options);
    expect(execute).toHaveBeenCalledTimes(2);
    expect(lines.filter((l) => l.includes("battery set to normal"))).toHaveLength(2);
    expect(lines[0]).toMatch(/node=speicher.*cause=untargeted/);
    // Den Fehler loggt `DeviceManager.command`, der Writer nicht noch einmal
    expect(lines.join("\n")).not.toMatch(/command failed|command flow failed/);
    // `force` ignoriert die Wartezeit
    open[1]?.reject(new Error("unbestätigt"));
    await flush();
    w.normalizeBatteries([STORAGE], batteryImage("hold", NORMALIZE_RETRY_MS + 1), {
      cause: "dryRun",
      force: true,
    });
    expect(execute).toHaveBeenCalledTimes(3);
  });

  it("idle() wartet auf alle laufenden Abläufe", async () => {
    const { writer: w, open, flush } = writer();
    w.normalizeBatteries([STORAGE], batteryImage("charge", 0), options);
    let done = false;
    const idle = w.idle().then(() => (done = true));
    await flush();
    expect(done).toBe(false);
    open[0]?.resolve();
    await idle;
    expect(done).toBe(true);
    expect(w.isPending("speicher")).toBe(false);
  });
});

describe("CommandWriter: Sperre gegenläufiger Befehle", () => {
  const SWITCH: ControlConsumer = {
    ...consumer,
    kind: "switch",
    node: { ...node, id: "plug", device: "plug", capability: "switch@1" },
    params: paramsOf({}, "switch"),
  };
  const decision = (action: "on" | "off"): Decision => ({
    ...{ consumer: "plug", action, changed: true },
    reason: { key: "core.reason.surplus" },
  });
  const empty: ProcessImage = { ts: 1000, nodes: new Map() };

  it("verwirft 2 s lang gegenläufige Entscheidungen und lässt gleichläufige durch", () => {
    const { writer: w, execute, lines } = writer();
    w.hold("plug", "on", 3000);
    expect(w.write([decision("off")], [SWITCH], empty)).toBe(0);
    expect(lines.join("\n")).toMatch(/decision held back.*consumer=plug.*action=off/);
    expect(w.write([decision("on")], [SWITCH], empty)).toBe(1);
    expect(execute).toHaveBeenCalledWith("plug", expect.objectContaining({ args: { on: true } }));
  });

  it("isHeld meldet die Sperre ohne Log", () => {
    const { writer: w, lines } = writer();
    w.hold("plug", "on", 3000);
    expect(w.isHeld("plug", "off", 2999)).toBe(true);
    expect(w.isHeld("plug", "on", 2999)).toBe(false);
    expect(w.isHeld("plug", "off", 3000)).toBe(false);
    expect(w.isHeld("andere", "off", 0)).toBe(false);
    expect(lines).toEqual([]);
  });

  it("lässt nach Ablauf der Sperre auch gegenläufige Entscheidungen durch", () => {
    const { writer: w, execute } = writer();
    w.hold("plug", "on", 3000);
    expect(w.write([decision("off")], [SWITCH], { ...empty, ts: 3000 })).toBe(1);
    expect(execute).toHaveBeenCalledWith("plug", expect.objectContaining({ args: { on: false } }));
  });
});

describe("CommandWriter: Phasenwechsel der Wallbox", () => {
  const decision: Decision = {
    ...{ consumer: "wallbox", action: "on", value: 13, phases: 1 },
    ...{ changed: true, reason: { key: "core.reason.phaseSwitch" } },
  };
  const charging = image({
    "charger@1/enabled": true,
    "charger@1/current": 6,
    "charger.phases@1/phases": 3,
  });
  const names = (execute: ReturnType<typeof writer>["execute"]) =>
    execute.mock.calls.map(([, body]) => body.name);

  /** Befehle sofort bestätigen */
  function confirming() {
    const ctx = writer();
    ctx.execute.mockImplementation(() => Promise.resolve({ confirmed: true }));
    ctx.values.set("wb/charger@1", { status: "charging" });
    ctx.values.set("wb/meter.power@1", { power: 4140 });
    return ctx;
  }

  it("schaltet um, sobald die Wallbox stromlos ist, und gibt danach den Verbraucher frei", async () => {
    const { writer: w, execute, clock, values, onPhaseAbort } = confirming();
    expect(w.write([decision], [consumer], charging)).toBe(1);
    await flushPromises();
    expect(names(execute)).toEqual(["enable"]);
    await clock.advanceAsync(4000);
    expect(names(execute)).toEqual(["enable"]);
    values.set("wb/charger@1", { status: "connected" });
    values.set("wb/meter.power@1", { power: 20 });
    await clock.advanceAsync(1000);
    expect(names(execute)).toEqual(["enable", "setPhases"]);
    expect(w.isPending("wallbox")).toBe(true);
    await clock.advanceAsync(PHASE_SETTLE_MS - 1);
    expect(w.isPending("wallbox")).toBe(true);
    await clock.advanceAsync(1);
    expect(w.isPending("wallbox")).toBe(false);
    expect(onPhaseAbort).not.toHaveBeenCalled();
  });

  it("ohne Leistungsmessung zählt nur der Status", async () => {
    const { writer: w, execute, clock, values } = confirming();
    values.delete("wb/meter.power@1");
    values.set("wb/charger@1", { status: "connected" });
    w.write([decision], [consumer], charging);
    await clock.advanceAsync(1000);
    expect(names(execute)).toEqual(["enable", "setPhases"]);
  });

  it("ein Status von vor der Pause zählt nicht, erst ein neuer Wert", async () => {
    const { writer: w, execute, clock, values, meta } = confirming();
    values.set("wb/charger@1", { status: "connected" });
    values.set("wb/meter.power@1", { power: 0 });
    meta.ts = clock.now();
    w.write([decision], [consumer], charging);
    await clock.advanceAsync(20_000);
    expect(names(execute)).toEqual(["enable"]);
    meta.ts = clock.now();
    await clock.advanceAsync(1000);
    expect(names(execute)).toEqual(["enable", "setPhases"]);
  });

  for (const quality of ["stale", "error"] as const) {
    it(`Qualität ${quality}: Abbruch nach 30 s mit Sperre`, async () => {
      const { writer: w, execute, clock, values, meta, onPhaseAbort } = confirming();
      values.set("wb/charger@1", { status: "connected" });
      values.delete("wb/meter.power@1");
      meta.quality = quality;
      w.write([decision], [consumer], charging);
      await clock.advanceAsync(PHASE_IDLE_TIMEOUT_MS + 1000);
      expect(names(execute)).toEqual(["enable"]);
      expect(onPhaseAbort).toHaveBeenCalledWith("wallbox");
    });
  }

  it("schon pausierte Wallbox mit älterem, gutem Wert: schaltet um", async () => {
    const { writer: w, execute, clock, values, meta } = confirming();
    values.set("wb/charger@1", { status: "connected" });
    values.set("wb/meter.power@1", { power: 0 });
    meta.ts = clock.now() - 20_000;
    const paused = image({ "charger@1/enabled": false, "charger.phases@1/phases": 3 });
    w.write([decision], [consumer], paused);
    await clock.advanceAsync(0);
    expect(names(execute)).toEqual(["setPhases"]);
  });

  it("ein fehlgeschlagener Befehl beendet den Ablauf ohne eigene Warnung", async () => {
    const { writer: w, execute, open, lines, flush } = writer();
    w.write([decision], [consumer], charging);
    open[0]?.reject(new Error("unbestätigt"));
    await flush();
    expect(names(execute)).toEqual(["enable"]);
    expect(w.isPending("wallbox")).toBe(false);
    expect(lines).toEqual([]);
  });

  it("ein unerwarteter Fehler im Ablauf endet als command flow failed", async () => {
    const { writer: w, execute, clock, values, lines } = confirming();
    values.set("wb/charger@1", {
      get status(): never {
        throw new Error("kaputt");
      },
    });
    w.write([decision], [consumer], charging);
    await clock.advanceAsync(0);
    expect(names(execute)).toEqual(["enable"]);
    expect(lines.join("\n")).toMatch(/command flow failed.*consumer=wallbox.*error=kaputt/);
    expect(w.isPending("wallbox")).toBe(false);
  });

  it("bricht nach 30 s ohne stromlos ab: kein setPhases, Sperre und Warnung", async () => {
    const { writer: w, execute, clock, values, lines, onPhaseAbort } = confirming();
    values.set("wb/charger@1", { status: "connected" });
    w.write([decision], [consumer], charging);
    await clock.advanceAsync(PHASE_IDLE_TIMEOUT_MS + 1000);
    expect(names(execute)).toEqual(["enable"]);
    expect(onPhaseAbort).toHaveBeenCalledWith("wallbox");
    expect(lines.join("\n")).toMatch(/phase switch aborted.*consumer=wallbox/);
    expect(w.isPending("wallbox")).toBe(false);
  });
});
