// Sicherheitsverhalten der Regelung mit dem Simulator (→ ADR-015, ADR-028): echter Core, echte
// Worker, Uhr im Zeitraffer. Jede Änderung am Sicherheitsverhalten bekommt hier einen Fall.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Clock } from "@voltgate/sdk";
import type { CommandBody, DatapointEntry } from "@voltgate/sdk/schema";
import { afterEach, describe, expect, it, vi, type MockInstance } from "vitest";
import { createClock } from "../../src/clock.js";
import { waitFor, type TestCore } from "../helpers.js";
import {
  asset,
  datapoint,
  modeOf,
  NOON,
  plant,
  running,
  scaledCore,
  sim,
  startCore,
  stopCore,
} from "./simulator.js";

afterEach(stopCore);

const isSetMode = (body: CommandBody, mode: string) =>
  body.capability === "battery.control@1" && body.name === "setMode" && body.args.mode === mode;

type Spies = Awaited<ReturnType<typeof scaledCore>>["core"]["ctx"];

/** Beim Beenden: bestätigtes `setMode normal` vor dem Stoppen der Addons, nichts an die Wallbox */
async function expectNormalFirst(
  commands: MockInstance<Spies["devices"]["command"]>,
  stopAddons: MockInstance<Spies["addons"]["stop"]>,
  ids: { battery: string; wallbox: string },
) {
  const battery = commands.mock.calls.findIndex(
    ([device, body]) => device === ids.battery && isSetMode(body, "normal"),
  );
  expect(battery).toBeGreaterThanOrEqual(0);
  await expect(commands.mock.results[battery]?.value).resolves.toMatchObject({ confirmed: true });
  expect(commands.mock.invocationCallOrder[battery]).toBeLessThan(
    stopAddons.mock.invocationCallOrder[0] ?? 0,
  );
  expect(commands.mock.calls.filter(([device]) => device === ids.wallbox)).toEqual([]);
}

describe("Sicherheit mit dem Simulator: Speicher", () => {
  it("Netzzähler fällt aus: nach holdAfterStale Speicher normal und Wallbox pausiert", async () => {
    const { core: c, api, ids } = await running();
    await api("POST", `/api/v1/addons/simulator/routes/fault/${ids.grid}`, { fault: "stale" });
    await waitFor(async () => (await modeOf(api, ids.battery)) === "normal", 10_000);
    await waitFor(
      async () => (await datapoint(api, ids.wallbox, "charger@1", "enabled")) === false,
      5000,
    );
    expect(c.logs.join("\n")).toMatch(/battery set to normal.*node=speicher.*cause=safe/);
  }, 30_000);

  it("Strategie-Addon deaktiviert: der Speicher kehrt auf normal zurück", async () => {
    const { core: c, api, ids } = await running();
    await api("PUT", "/api/v1/addons/strategy-battery/enabled", { enabled: false });
    await waitFor(async () => (await modeOf(api, ids.battery)) === "normal", 8000);
    expect(c.logs.join("\n")).toMatch(/battery set to normal.*node=speicher.*cause=untargeted/);
  }, 30_000);

  it("Schattenbetrieb: der Speicher geht genau einmal auf normal", async () => {
    const { core: c, api, ids } = await running();
    const commands = vi.spyOn(c.ctx.devices, "command");
    await api("PUT", "/api/v1/control/settings", { dryRun: true });
    await waitFor(async () => (await modeOf(api, ids.battery)) === "normal", 8000);
    const cycles = c.ctx.control.health().cycle.count;
    await waitFor(() => c.ctx.control.health().cycle.count > cycles + 5, 5000);
    const battery = commands.mock.calls.filter(([device]) => device === ids.battery);
    expect(battery.map(([, body]) => body.args.mode)).toEqual(["normal"]);
    expect(await modeOf(api, ids.battery)).toBe("normal");
  }, 30_000);

  it("Beenden: setMode normal kommt vor dem Stoppen der Addons an, die Wallbox bekommt nichts", async () => {
    const { core: c, ids } = await running();
    const commands = vi.spyOn(c.ctx.devices, "command");
    const stopAddons = vi.spyOn(c.ctx.addons, "stop");
    await stopCore();
    await expectNormalFirst(commands, stopAddons, ids);
    expect(c.logs.join("\n")).toMatch(/control shutdown.*batteries=1/);
  }, 30_000);
});

describe("Sicherheit mit dem Simulator: Halten am Speicher", () => {
  /** Ohne Strategie-Addon: Speicher hält, solange die Wallbox lädt (→ ADR-039) */
  async function holding(clock: Clock = createClock(30, NOON)) {
    const ctx = await scaledCore(clock);
    const ids = await plant(ctx.api);
    await ctx.api("PUT", "/api/v1/assets/speicher", {
      ...{ function: "storage", name: "Speicher" },
      settings: { holdWhile: ["wallbox"] },
    });
    await ctx.api("PUT", "/api/v1/control/settings", { dryRun: false, cycleInterval: 2 });
    await waitFor(
      async () => (await datapoint(ctx.api, ids.wallbox, "charger@1", "status")) === "charging",
      8000,
    );
    await waitFor(async () => (await modeOf(ctx.api, ids.battery)) === "hold", 8000);
    return { ...ctx, ids };
  }

  it("Wallbox lädt → hold, Fahrzeug getrennt → nach 60 s normal", async () => {
    const clock = createClock(30, NOON);
    const { core: c, api, ids } = await holding(clock);
    expect(c.logs.join("\n")).toMatch(
      /battery mode.*storage=speicher.*mode=hold.*batteryHoldWhile/,
    );
    await api("POST", `/api/v1/addons/simulator/routes/charger/${ids.wallbox}`, {
      connected: false,
    });
    const stopped = clock.now();
    await waitFor(async () => (await modeOf(api, ids.battery)) === "normal", 10_000);
    // Der Nachlauf zählt ab dem letzten Zyklus, in dem die Wallbox noch lud (Takt 2 s)
    expect(clock.now() - stopped).toBeGreaterThanOrEqual(58_000);
    expect(c.logs.join("\n")).toMatch(/battery set to normal.*node=speicher.*cause=untargeted/);
  }, 30_000);

  it("Beenden, während der Speicher hält: setMode normal vor dem Stoppen der Addons", async () => {
    const { core: c, ids } = await holding();
    const commands = vi.spyOn(c.ctx.devices, "command");
    const stopAddons = vi.spyOn(c.ctx.addons, "stop");
    await stopCore();
    await expectNormalFirst(commands, stopAddons, ids);
  }, 30_000);

  it("Beenden 5 s nach einem Wechsel des Modus: setMode normal ohne Mindestabstand", async () => {
    const clock = createClock(30, NOON);
    const { core: c, ids } = await holding(clock);
    const changedAt = c.ctx.control["storages"]["lastModeChange"].get("speicher")?.at ?? 0;
    // Als läge der letzte Wechsel genau 5 s zurück
    c.ctx.control["storages"]["lastModeChange"].set("speicher", {
      mode: "hold",
      at: clock.now() - 5000,
    });
    expect(changedAt).toBeGreaterThan(0);
    const commands = vi.spyOn(c.ctx.devices, "command");
    const stopAddons = vi.spyOn(c.ctx.addons, "stop");
    await stopCore();
    await expectNormalFirst(commands, stopAddons, ids);
  }, 30_000);

  it("Netzzähler fällt aus: normal trotz laufender Wallbox (cause=safe)", async () => {
    const { core: c, api, ids } = await holding();
    await api("POST", `/api/v1/addons/simulator/routes/fault/${ids.grid}`, { fault: "stale" });
    await waitFor(async () => (await modeOf(api, ids.battery)) === "normal", 10_000);
    expect(c.logs.join("\n")).toMatch(/battery set to normal.*node=speicher.*cause=safe/);
  }, 30_000);

  it("Wechsel in den Schattenbetrieb: genau einmal normal", async () => {
    const { core: c, api, ids } = await holding();
    const commands = vi.spyOn(c.ctx.devices, "command");
    await api("PUT", "/api/v1/control/settings", { dryRun: true });
    await waitFor(async () => (await modeOf(api, ids.battery)) === "normal", 8000);
    const cycles = c.ctx.control.health().cycle.count;
    await waitFor(() => c.ctx.control.health().cycle.count > cycles + 5, 5000);
    const battery = commands.mock.calls.filter(([device]) => device === ids.battery);
    expect(battery.map(([, body]) => body.args.mode)).toEqual(["normal"]);
    expect(await modeOf(api, ids.battery)).toBe("normal");
  }, 30_000);
});

describe("Sicherheit mit dem Simulator: Reserve aus dem Netz halten", () => {
  /** Winternacht ohne PV: Speicher mit 5 % bei 10 % Reserve, Wallbox ohne Fahrzeug, keine Strategie */
  async function lowStorage(capacity: number, keepReserve = true) {
    const ctx = await scaledCore(createClock(30, Date.UTC(2026, 0, 10, 0, 45)));
    const { api } = ctx;
    const battery = { capacity, soc: 5, reserveSoc: 10, maxPower: 5000 };
    const ids = {
      grid: await asset(api, sim("sim-grid", "Netz"), "grid"),
      battery: await asset(api, sim("sim-battery", "Speicher", battery), "storage", true),
      wallbox: await asset(
        api,
        sim("sim-charger", "Wallbox", { connected: false }),
        "consumer",
        true,
      ),
    };
    const settings = { keepReserve };
    await api("PUT", "/api/v1/assets/speicher", {
      function: "storage",
      name: "Speicher",
      settings,
    });
    const commands = vi.spyOn(ctx.core.ctx.devices, "command");
    await api("PUT", "/api/v1/control/settings", { dryRun: false, cycleInterval: 2 });
    const batteryModes = () =>
      commands.mock.calls
        .filter(([device]) => device === ids.battery)
        .map(([, body]) => body.args.mode);
    return { ...ctx, ids, commands, batteryModes };
  }

  /** Speicher lädt gerade nach (12 min Core-Zeit bis zur Reserve) */
  async function refilling() {
    const ctx = await lowStorage(20_000);
    await waitFor(async () => (await modeOf(ctx.api, ctx.ids.battery)) === "charge", 8000);
    return ctx;
  }

  it("lädt ohne Strategie bis zur Reserve und geht auf normal", async () => {
    const { core: c, api, ids, batteryModes } = await lowStorage(1000);
    await waitFor(() => batteryModes().length === 2, 10_000);
    await waitFor(async () => (await modeOf(api, ids.battery)) === "normal", 5000);
    const cycles = c.ctx.control.health().cycle.count;
    await waitFor(() => c.ctx.control.health().cycle.count > cycles + 5, 5000);
    expect(batteryModes()).toEqual(["charge", "normal"]);
    expect(await datapoint(api, ids.battery, "battery@1", "soc")).toBeGreaterThanOrEqual(9.9);
    expect(c.logs.join("\n")).toMatch(
      /battery mode.*storage=speicher.*mode=charge.*batteryReserveRefill/,
    );
  }, 30_000);

  it("ohne Option kein charge", async () => {
    const { core: c, batteryModes } = await lowStorage(1000, false);
    const cycles = c.ctx.control.health().cycle.count;
    await waitFor(() => c.ctx.control.health().cycle.count > cycles + 15, 8000);
    expect(batteryModes()).toEqual([]);
  }, 30_000);

  it("Netzzähler fällt während des Nachladens aus: normal (cause=safe)", async () => {
    const { core: c, api, ids } = await refilling();
    await api("POST", `/api/v1/addons/simulator/routes/fault/${ids.grid}`, { fault: "stale" });
    await waitFor(async () => (await modeOf(api, ids.battery)) === "normal", 10_000);
    expect(c.logs.join("\n")).toMatch(/battery set to normal.*node=speicher.*cause=safe/);
  }, 30_000);

  it("Beenden während des Nachladens: setMode normal vor dem Stoppen der Addons", async () => {
    const { core: c, ids, commands } = await refilling();
    const stopAddons = vi.spyOn(c.ctx.addons, "stop");
    commands.mockClear();
    await stopCore();
    await expectNormalFirst(commands, stopAddons, ids);
  }, 30_000);
});

describe("Sicherheit mit dem Simulator: Netzladen nach Prognose", () => {
  it("ohne Verlauf bleibt der Speicher normal und lädt nie aus dem Netz", async () => {
    const { core: c, api } = await scaledCore();
    const ids = await plant(api);
    await api("POST", "/api/v1/devices", sim("sim-forecast", "Prognose"));
    await api("PUT", "/api/v1/control/settings", { dryRun: false, cycleInterval: 2 });
    const commands = vi.spyOn(c.ctx.devices, "command");
    await api("PUT", "/api/v1/addons/strategy-battery/enabled", { enabled: true, confirm: true });
    const path = "/api/v1/strategies/strategy-battery/forecast/targets/speicher";
    await api("PUT", path, { enabled: true, config: {} });
    type Target = { directive: { value: string; reason: { key: string } } | null };
    const directive = async () => (await api<Target>("GET", path)).directive;
    await waitFor(
      async () => (await directive())?.reason.key === "strategy-battery.forecast.reason.tooLittle",
      10_000,
    );
    expect((await directive())?.value).toBe("normal");
    const cycles = c.ctx.control.health().cycle.count;
    await waitFor(() => c.ctx.control.health().cycle.count > cycles + 5, 5000);
    expect(await modeOf(api, ids.battery)).toBe("normal");
    const charge = commands.mock.calls.filter(([, body]) => isSetMode(body, "charge"));
    expect(charge).toEqual([]);
  }, 30_000);
});

describe("Sicherheit mit dem Simulator: Handschaltung „ignorieren“", () => {
  /** Netz und eine Steckdose ohne Überschuss (Smart bleibt aus), Handschaltung „ignorieren“ */
  async function ignoring() {
    const ctx = await scaledCore();
    const { api } = ctx;
    await asset(api, sim("sim-grid", "Netz"), "grid");
    const plug = await asset(api, sim("sim-switch", "Plug", { manual: true }), "consumer", true);
    const settings = { nominalPower: 2000, onManual: "ignore" };
    await api("PUT", "/api/v1/consumers/plug", { settings });
    await api("PUT", "/api/v1/control/settings", { dryRun: false, cycleInterval: 2 });
    const cycles = ctx.core.ctx.control.health().cycle.count;
    await waitFor(() => ctx.core.ctx.control.health().cycle.count > cycles + 3, 5000);
    const isOn = () => datapoint(api, plug, "switch@1", "on");
    const press = (on: boolean) =>
      api("POST", `/api/v1/addons/simulator/routes/switch/${plug}`, { on });
    return { ...ctx, plug, isOn, press };
  }

  it("schaltet einmal zurück, beim zweiten Mal gilt „Modus mit Ablauf“", async () => {
    const { core: c, api, isOn, press } = await ignoring();
    await press(true);
    // Erst wenn der Core die Handschaltung gesehen hat, zeigt „aus“ die Rückschaltung
    const ignored = /manual switch.*consumer=plug.*reason=core.reason.manualIgnored/;
    await waitFor(() => c.logs.some((l) => ignored.test(l)), 5000);
    await waitFor(async () => (await isOn()) === false, 5000);
    // Während der Bestätigung eines Befehls zählt eine Meldung nicht als Handschaltung
    await waitFor(() => !c.ctx.control["writer"].isPending("plug"), 5000);
    await new Promise((resolve) => setTimeout(resolve, 100));
    await press(true);
    await waitFor(() => c.logs.some((l) => l.includes("manual revert limit")), 5000);
    const cycles = c.ctx.control.health().cycle.count;
    await waitFor(() => c.ctx.control.health().cycle.count > cycles + 5, 5000);
    expect(await isOn()).toBe(true);
    const status = await api<{ consumer: { manual: unknown } }>("GET", "/api/v1/consumers/plug");
    expect(status.consumer.manual).toMatchObject({ mode: "on" });
  }, 30_000);

  it("schaltet ein Gerät im Fehlermodus nicht zurück", async () => {
    const { core: c, api, plug, press } = await ignoring();
    // Takt anhalten, damit der Fehler sicher vor dem nächsten Zyklus gilt
    c.ctx.control["timer"].stop();
    const commands = vi.spyOn(c.ctx.devices, "command");
    await press(true);
    await waitFor(() => c.logs.some((l) => /manual switch.*consumer=plug/.test(l)), 5000);
    await api("POST", `/api/v1/addons/simulator/routes/fault/${plug}`, { fault: "timeout" });
    const quality = async () => {
      const detail = await api<{ datapoints: DatapointEntry[] }>("GET", `/api/v1/devices/${plug}`);
      return detail.datapoints.find((d) => d.key === "on")?.quality;
    };
    await waitFor(async () => (await quality()) === "error", 5000);
    for (let i = 0; i < 3; i++) {
      await new Promise((resolve) => setTimeout(resolve, 100));
      await c.ctx.control.runCycle();
    }
    expect(commands).not.toHaveBeenCalled();
    const [entry] = c.ctx.control.decisions({ consumer: "plug" });
    expect(entry?.decisions[0]?.reason.key).toBe("core.reason.unreachable");
  }, 30_000);
});

describe("Sicherheit mit dem Simulator: Aktualität der Eingänge", () => {
  it("Netzwert `good`, aber älter als 30 s: Banner gridStale, danach sicherer Zustand", async () => {
    const { core: c, api, ids } = await running();
    // Gerätetyp mit großem `staleAfter`: der letzte Wert bleibt lange `good`
    c.ctx.devices.datapoints["devices"].get(ids.grid)!.staleAfterMs = 3_600_000;
    await api("POST", `/api/v1/addons/simulator/routes/fault/${ids.grid}`, { fault: "stale" });
    const paused = /control paused.*reason=core.reason.gridStale/;
    await waitFor(() => c.logs.some((line) => paused.test(line)), 5000);
    const detail = await api<{ datapoints: DatapointEntry[] }>(
      "GET",
      `/api/v1/devices/${ids.grid}`,
    );
    expect(detail.datapoints.find((d) => d.key === "power")?.quality).toBe("good");
    expect(c.ctx.control.pause()?.key).toBe("core.reason.gridStale");
    await waitFor(async () => (await modeOf(api, ids.battery)) === "normal", 10_000);
    await waitFor(
      async () => (await datapoint(api, ids.wallbox, "charger@1", "enabled")) === false,
      5000,
    );
    expect(c.logs.join("\n")).toMatch(/battery set to normal.*node=speicher.*cause=safe/);
  }, 30_000);

  it("der Zähler eines Stromkreises ist `stale`: nichts wird eingeschaltet", async () => {
    const { core: c, api, call } = await scaledCore();
    await asset(api, sim("sim-grid", "Netz"), "grid");
    await asset(api, sim("sim-pv", "PV", { kwp: 20 }), "producer");
    type Created = { assets: { id: string; device: string }[] };
    const measurement = await api<Created>("POST", "/api/v1/assets", {
      device: sim("sim-house", "Zähler Keller"),
      assets: [{ function: "measurement", name: "Zähler Keller", switchable: false }],
    });
    const { id: meterAsset, device: meter } = measurement.assets[0];
    const circuit = { name: "Keller", parent: null, maxCurrent: 25, maxPower: null };
    const created = await call("POST", "/api/v1/house/circuits", { ...circuit, meter: meterAsset });
    expect(created.statusCode, created.body).toBe(201);
    const body = {
      device: sim("sim-switch", "Plug", { power: 1000 }),
      assets: [{ function: "consumer", name: "Plug", switchable: true, circuit: "keller" }],
    };
    await api("POST", "/api/v1/assets", body);
    await api("PUT", "/api/v1/consumers/plug", { settings: { nominalPower: 1000, onDelay: 0 } });
    const quality = async () => {
      const detail = await api<{ datapoints: DatapointEntry[] }>("GET", `/api/v1/devices/${meter}`);
      return detail.datapoints.find((d) => d.key === "power")?.quality;
    };
    await waitFor(async () => (await quality()) === "good", 5000);
    await api("POST", `/api/v1/addons/simulator/routes/fault/${meter}`, { fault: "stale" });
    await waitFor(async () => (await quality()) === "stale", 5000);
    const commands = vi.spyOn(c.ctx.devices, "command");
    await api("PUT", "/api/v1/control/settings", { dryRun: false, cycleInterval: 2 });
    const cycles = c.ctx.control.health().cycle.count;
    await waitFor(() => c.ctx.control.health().cycle.count > cycles + 6, 5000);
    expect(commands).not.toHaveBeenCalled();
    const [entry] = c.ctx.control.decisions({ consumer: "plug" });
    expect(entry?.decisions[0]?.reason).toEqual({
      key: "core.reason.circuitUnmeasured",
      params: { circuit: "Keller" },
    });
    // Gegenprobe: mit Messung schaltet die Steckdose ein
    await api("POST", `/api/v1/addons/simulator/routes/fault/${meter}`, { fault: "none" });
    await waitFor(() => commands.mock.calls.some(([, b]) => b.name === "set" && b.args.on), 8000);
  }, 30_000);
});

describe("Sicherheit mit dem Simulator: Phasenwechsel der Wallbox", () => {
  it("schaltet unter Last erst stromlos um; Strom und Freigabe setzt ein Folgezyklus", async () => {
    const { core: c, api } = await scaledCore();
    await asset(api, sim("sim-grid", "Netz"), "grid");
    await asset(api, sim("sim-pv", "PV", { kwp: 20 }), "producer");
    const wallbox = await asset(api, sim("sim-charger", "Wallbox"), "consumer", true);
    const settings = { phaseSwitch: "3", onDelay: 0 };
    await api("PUT", "/api/v1/consumers/wallbox", { settings });
    await api("PUT", "/api/v1/control/settings", { dryRun: false, cycleInterval: 2 });
    const status = () => datapoint(api, wallbox, "charger@1", "status");
    await waitFor(async () => (await status()) === "charging", 8000);
    // Jeden Befehl mit dem Status der Wallbox beim Senden festhalten
    const sent: { name: string; args: CommandBody["args"]; status: unknown }[] = [];
    const execute = c.ctx.devices.command.bind(c.ctx.devices);
    vi.spyOn(c.ctx.devices, "command").mockImplementation((device, body, origin) => {
      const values = c.ctx.devices.datapoints.values(device, "charger@1");
      if (device === wallbox)
        sent.push({ name: body.name, args: body.args, status: values.status });
      return execute(device, body, origin);
    });
    await api("PUT", "/api/v1/consumers/wallbox", { settings: { ...settings, phaseSwitch: "1" } });
    await waitFor(
      async () => (await datapoint(api, wallbox, "charger.phases@1", "phases")) === 1,
      8000,
    );
    await waitFor(async () => (await status()) === "charging", 8000);
    const names = sent.map((each) => each.name);
    const switched = names.indexOf("setPhases");
    expect(names.slice(0, switched + 1)).toEqual(["enable", "setPhases"]);
    expect(sent[0]?.args).toEqual({ enabled: false });
    expect(sent[switched]?.status).not.toBe("charging");
    expect(sent.slice(switched + 1).map((each) => each.name)).toContain("enable");
    expect(sent.at(-1)?.args).toEqual({ enabled: true });
  }, 30_000);
});

describe("Sicherheit mit dem Simulator: Schutzzeiten über einen Neustart", () => {
  it("die Sperrzeit einer Steckdose gilt auch nach einem Neustart des Core", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "voltgate-restart-"));
    const firstClock = createClock(30, NOON);
    const { core: first, api } = await scaledCore(firstClock, dataDir);
    await asset(api, sim("sim-grid", "Netz"), "grid");
    await asset(api, sim("sim-pv", "PV", { kwp: 20 }), "producer");
    const plug = await asset(api, sim("sim-switch", "Plug", { power: 1000 }), "consumer", true);
    const settings = { nominalPower: 1000, onDelay: 0 };
    await api("PUT", "/api/v1/consumers/plug", { settings });
    await api("PUT", "/api/v1/control/settings", { dryRun: false, cycleInterval: 2 });
    const isOn = (c: TestCore) => c.ctx.devices.datapoints.values(plug, "switch@1").on;
    await waitFor(() => isOn(first) === true, 8000);
    // Sperrzeit erst jetzt, sonst gälte sie schon ab dem Start; ausschalten über den Modus, dann
    // zurück auf Smart: die Sperrzeit hält die Steckdose aus
    await api("PUT", "/api/v1/consumers/plug", { settings: { ...settings, minOffTime: 300 } });
    await api("PUT", "/api/v1/consumers/plug/mode", { mode: "off" });
    const stored = () => first.ctx.control.store.consumerTimes().get("plug");
    await waitFor(() => isOn(first) === false && stored()?.on === false, 8000);
    await api("PUT", "/api/v1/consumers/plug/mode", { mode: "smart" });
    const offAt = stored()?.lastOff ?? 0;
    await stopCore();

    // Neustart 150 s nach dem Ende: ohne gespeicherte Zeiten käme die Steckdose erst 300 s nach
    // dem Start, mit ihnen 300 s nach dem Ausschalten
    const restart = firstClock.now() + 150_000;
    const secondClock = createClock(30, restart);
    const second = await startCore(secondClock, dataDir);
    await waitFor(() => isOn(second) === true, 20_000);
    expect(secondClock.now()).toBeGreaterThanOrEqual(offAt + 300_000);
    expect(secondClock.now()).toBeLessThan(restart + 300_000);
    const reasons = second.ctx.control
      .decisions({ consumer: "plug" })
      .map((entry) => entry.decisions[0]?.reason.key);
    expect(reasons).toContain("core.reason.minOffTime");
  }, 40_000);
});

describe("Sicherheit mit dem Simulator: Wallbox von Hand gestartet", () => {
  it("lädt mit dem Strom vom Gerät weiter, erst „An“ in voltgate lädt mit voller Leistung", async () => {
    const { core: c, api } = await scaledCore();
    await asset(api, sim("sim-grid", "Netz"), "grid");
    const wallbox = await asset(api, sim("sim-charger", "Wallbox"), "consumer", true);
    await api("PUT", "/api/v1/control/settings", { dryRun: false, cycleInterval: 2 });
    const cycles = (n: number) => {
      const from = c.ctx.control.health().cycle.count;
      return waitFor(() => c.ctx.control.health().cycle.count > from + n, 5000);
    };
    await cycles(6);
    const commands = vi.spyOn(c.ctx.devices, "command");
    const inApp = (change: { enabled?: boolean; current?: number }) =>
      api("POST", `/api/v1/addons/simulator/routes/charger/${wallbox}`, change);
    const manual = async () =>
      (await api<{ consumer: { manual: unknown } }>("GET", "/api/v1/consumers/wallbox")).consumer
        .manual;
    await inApp({ enabled: true, current: 7 });
    await waitFor(async () => (await manual()) !== null, 5000);
    await cycles(5);
    await inApp({ current: 10 });
    await waitFor(async () => ((await manual()) as { current: number }).current === 10, 5000);
    await cycles(5);
    expect(commands).not.toHaveBeenCalled();
    expect(await datapoint(api, wallbox, "charger@1", "current")).toBe(10);
    await api("PUT", "/api/v1/consumers/wallbox/mode", { mode: "on" });
    await waitFor(async () => (await datapoint(api, wallbox, "charger@1", "current")) === 16, 5000);
  }, 30_000);
});
