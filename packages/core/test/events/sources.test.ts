import type { DeviceInfo, Reason, VoltgateEvent } from "@voltgate/sdk/schema";
import { FakeClock, flushPromises } from "@voltgate/sdk/testing";
import { describe, expect, it } from "vitest";
import type { HostListener } from "../../src/addons/worker-host.js";
import { openDatabase } from "../../src/db/database.js";
import { migrate } from "../../src/db/migrate.js";
import { VOLTGATE_MIGRATIONS } from "../../src/db/migrations/voltgate/index.js";
import { SettingsRepo } from "../../src/db/settings-repo.js";
import { EventBus, type NotifyDecision } from "../../src/events/bus.js";
import { DeviceMonitor } from "../../src/events/device-monitor.js";
import { CoreEventSources, emitSession } from "../../src/events/sources.js";
import { SessionTracker } from "../../src/history/sessions.js";
import { createLogger } from "../../src/logger.js";

const MINUTE = 60_000;

function busOf(clock: FakeClock) {
  const logger = createLogger({
    level: "info",
    now: () => clock.now(),
    sink: { out() {}, err() {} },
  });
  const bus = new EventBus({ clock, logger });
  const events: VoltgateEvent[] = [];
  bus.on((event) => void events.push(event));
  return { bus, events, logger };
}

function device(state: DeviceInfo["status"]["state"]): DeviceInfo {
  return {
    ...{ id: "pv", addon: "shelly", type: "shelly", name: "PV-Zähler", enabled: true, created: 0 },
    identity: null,
    ...{ provides: [], model: null, status: { state, message: state === "ok" ? null : "timeout" } },
  };
}

const NO_ASSETS = { byDevice: () => [] };

describe("DeviceMonitor", () => {
  it("meldet ein Gerät nach 10 min ohne Verbindung einmal pro Ausfall", () => {
    const clock = new FakeClock();
    const { bus, events } = busOf(clock);
    let state: DeviceInfo["status"]["state"] = "error";
    const monitor = new DeviceMonitor({
      bus,
      clock,
      devices: { list: () => [device(state)] },
      assets: NO_ASSETS,
    });
    monitor.start();
    clock.advance(9 * MINUTE);
    expect(events).toEqual([]);
    clock.advance(MINUTE);
    expect(events).toEqual([
      expect.objectContaining({
        event: "device.unreachable",
        source: "core",
        text: { key: "core.event.deviceUnreachable", params: { device: "PV-Zähler", minutes: 10 } },
        data: expect.objectContaining({ device: "pv", addon: "shelly", message: "timeout" }),
      }),
    ]);
    clock.advance(30 * MINUTE);
    expect(events).toHaveLength(1);
    state = "ok";
    clock.advance(MINUTE);
    state = "offline";
    clock.advance(11 * MINUTE);
    expect(events).toHaveLength(2);
    monitor.stop();
  });

  it("nennt alle Geräte der Verbindung in einer Meldung", () => {
    const clock = new FakeClock();
    const { bus, events } = busOf(clock);
    const byDevice = (id: string) =>
      id === "pv"
        ? [
            { id: "ess", name: "Speicher" },
            { id: "dach", name: "PV" },
          ]
        : [];
    const devices = { list: () => [device("error")] };
    const monitor = new DeviceMonitor({ bus, clock, devices, assets: { byDevice } });
    monitor.start();
    clock.advance(10 * MINUTE);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      text: { params: { device: "Speicher, PV", minutes: 10 } },
      data: { device: "pv", name: "PV-Zähler" },
      assets: ["ess", "dach"],
    });
    monitor.stop();
  });
});

const NO_DEVICES = {
  list: () => [],
  providesMap: () => new Map<string, readonly string[]>(),
  datapoints: { entries: () => [] },
};

function sources(options: { pause?: () => Reason | null; version?: string } = {}) {
  const clock = new FakeClock();
  const { bus, events, logger } = busOf(clock);
  const db = openDatabase(":memory:");
  migrate(db, VOLTGATE_MIGRATIONS);
  const settings = new SettingsRepo(db);
  const cycles = new Set<() => void>();
  const hosts = new Set<HostListener>();
  const version = { value: options.version ?? "1.2.0" };
  const deps = {
    ...{ bus, clock, logger, settings, devices: NO_DEVICES, assets: NO_ASSETS },
    notifications: { runSettings: () => ({ threshold: 10, delay: 5 }), runChanged: () => {} },
    control: {
      consumers: () => ({ dryRun: false, consumers: [] }),
      pause: options.pause ?? (() => null),
      onCycle: (listener: () => void) => (cycles.add(listener), () => cycles.delete(listener)),
    },
    platform: {
      info: async () => ({ updateAvailable: true, latest: { version: version.value } }),
    },
    host: { listen: (l: HostListener) => (hosts.add(l), () => void hosts.delete(l)) },
  };
  const eventSources = new CoreEventSources(deps);
  eventSources.start();
  const cycle = () => cycles.forEach((listener) => listener());
  return { clock, events, settings, eventSources, cycle, hosts, version, deps };
}

describe("EventBus", () => {
  const setup = (decide: NotifyDecision) => {
    const clock = new FakeClock();
    const lines: string[] = [];
    const sink = { out: (l: string) => void lines.push(l), err: (l: string) => void lines.push(l) };
    const logger = createLogger({ level: "info", now: () => clock.now(), sink });
    return { bus: new EventBus({ clock, logger, decide }), lines };
  };
  const text = { key: "core.event.consumerStarted" };

  it("trägt Geräte und Entscheidung ein, ohne Regel fehlt notify", () => {
    const { bus } = setup((event) => (event === "consumer.started" ? false : undefined));
    expect(bus.emit("core", "consumer.started", text, {}, ["a"])).toMatchObject({
      assets: ["a"],
      notify: false,
    });
    const general = bus.emit("core", "update.available", text);
    expect(general).not.toHaveProperty("notify");
    expect(general).not.toHaveProperty("assets");
  });

  it("stellt zu, wenn die Entscheidung scheitert, und loggt den Fehler", () => {
    const { bus, lines } = setup(() => {
      throw new Error("db locked");
    });
    expect(bus.emit("core", "consumer.started", text, {}, ["a"]).notify).toBe(true);
    expect(lines.join("\n")).toContain(
      'msg="notification decision failed" event=consumer.started error="db locked"',
    );
  });
});

describe("CoreEventSources", () => {
  it("meldet die Pause der Regelung erst nach 60 s und einmal pro Ausfall", () => {
    let pause: Reason | null = {
      key: "core.reason.gridStale",
      params: { device: "Zähler", age: 5 },
    };
    const { clock, events, cycle, eventSources } = sources({ pause: () => pause });
    cycle();
    clock.advance(59_000);
    cycle();
    expect(events).toEqual([]);
    clock.advance(1000);
    cycle();
    cycle();
    expect(events.map((e) => e.event)).toEqual(["control.paused"]);
    expect(events[0]?.text).toEqual({
      key: "core.event.controlPaused",
      params: { device: "Zähler", age: 5 },
    });
    pause = null;
    cycle();
    pause = { key: "core.reason.noGrid" };
    clock.advance(120_000);
    cycle();
    expect(events).toHaveLength(1);
    eventSources.stop();
  });

  it("meldet ein ausgefallenes Addon beim Wechsel nach failed", () => {
    const { events, hosts, eventSources } = sources();
    const failed = { state: "failed", error: "boom", restarts: 5, nextRetryAt: null } as const;
    hosts.forEach((l) => l.status?.("tibber", failed));
    hosts.forEach((l) => l.status?.("tibber", failed));
    hosts.forEach((l) => l.status?.("tibber", { ...failed, state: "running", error: null }));
    hosts.forEach((l) => l.status?.("tibber", failed));
    expect(events.map((e) => [e.event, e.data])).toEqual([
      ["addon.failed", { addon: "tibber", error: "boom" }],
      ["addon.failed", { addon: "tibber", error: "boom" }],
    ]);
    eventSources.stop();
  });

  it("meldet ein Update einmal pro Version, auch nach einem Neustart", async () => {
    const { clock, events, eventSources, version, deps } = sources();
    await clock.advanceAsync(5 * MINUTE);
    await flushPromises();
    expect(events.map((e) => e.text)).toEqual([
      { key: "core.event.updateAvailable", params: { version: "1.2.0" } },
    ]);
    eventSources.stop();
    const restarted = new CoreEventSources(deps);
    restarted.start();
    await clock.advanceAsync(5 * MINUTE);
    expect(events).toHaveLength(1);
    version.value = "1.3.0";
    await clock.advanceAsync(6 * 60 * MINUTE);
    await flushPromises();
    expect(events.map((e) => e.data)).toEqual([{ version: "1.2.0" }, { version: "1.3.0" }]);
    restarted.stop();
  });

  it("meldet Beginn und Ende einer Sitzung mit Energie", () => {
    const clock = new FakeClock();
    const { bus, events } = busOf(clock);
    const tracker = new SessionTracker(
      () => "s1",
      (kind, record) => emitSession(bus, kind, record),
    );
    const input = {
      consumer: "wallbox",
      name: "Wallbox",
      kind: "charger",
      active: true,
      power: 11_000,
    };
    const context = { gridShare: 0.5, price: null };
    for (let ts = 0; ts <= 3_600_000; ts += MINUTE) tracker.update([input], { ...context, ts });
    tracker.update([{ ...input, active: false }], { ...context, ts: 3_600_000 });
    expect(events.map((e) => [e.event, e.text])).toEqual([
      [
        "session.started",
        { key: "core.event.sessionStarted", params: { consumer: "Wallbox", energy: 0 } },
      ],
      [
        "session.ended",
        { key: "core.event.sessionEnded", params: { consumer: "Wallbox", energy: 11 } },
      ],
    ]);
    expect(events[1]?.assets).toEqual(["wallbox"]);
    expect(events[1]?.data).toMatchObject({
      consumer: "wallbox",
      energy: 11_000,
      solar: 5500,
      end: 3_600_000,
    });
  });
});
