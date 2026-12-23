import { CORE_CAPABILITIES, type DatapointEntry } from "@voltgate/sdk/schema";
import { FakeClock } from "@voltgate/sdk/testing";
import { describe, expect, it } from "vitest";
import type { CapabilityRegistry } from "../../src/devices/capability-registry.js";
import { CommandService, type ExternalChange } from "../../src/devices/commands.js";
import { DatapointStore, narrowDatapoints } from "../../src/devices/datapoints.js";
import { createLogger } from "../../src/logger.js";

const registry = {
  find: (id: string) => CORE_CAPABILITIES.find((c) => c.id === id),
  get: (id: string) => {
    const capability = CORE_CAPABILITIES.find((c) => c.id === id);
    if (!capability) throw new Error(id);
    return capability;
  },
} as unknown as CapabilityRegistry;

const DEVICE = {
  id: "plug",
  addon: "sim",
  provides: ["switch@1", "meter.power@1"],
  staleAfterMs: 30_000,
};

function setup() {
  const clock = new FakeClock();
  const logs: string[] = [];
  const logger = createLogger({ sink: { out: (l) => logs.push(l), err: (l) => logs.push(l) } });
  const changes: DatapointEntry[][] = [];
  const store = new DatapointStore({ clock, logger, registry, onChange: (c) => changes.push(c) });
  store.track(DEVICE, false);
  return { clock, logs, logger, changes, store };
}

describe("Datenpunkte", () => {
  it("prüft Typ und Einheit gegen die Capability und verwirft ungültige Werte", () => {
    const { store, logs, clock } = setup();
    const ts = clock.now();
    store.publish("sim", {
      device: "plug",
      capability: "meter.power@1",
      values: { power: 1800, energyImport: "x", foo: 1 },
      ts,
    });
    expect(store.entries()).toEqual([
      {
        device: "plug",
        capability: "meter.power@1",
        key: "power",
        value: 1800,
        unit: "W",
        ts,
        quality: "good",
      },
    ]);
    expect(logs.filter((l) => l.includes("datapoint invalid"))).toHaveLength(2);
    store.publish("other", { device: "plug", capability: "switch@1", values: { on: true }, ts });
    store.publish("sim", { device: "plug", capability: "battery@1", values: { soc: 50 }, ts });
    expect(store.entries()).toHaveLength(1);
    expect(logs.some((l) => l.includes("datapoints of unknown device"))).toBe(true);
    expect(logs.some((l) => l.includes("capability not provided"))).toBe(true);
  });

  it("meldet einen ungültigen Wert einmal je Beginn, mit Gegenmeldung", () => {
    const { store, logs, clock } = setup();
    const publish = (energyImport: unknown) =>
      store.publish("sim", {
        ...{ device: "plug", capability: "meter.power@1" },
        ...{ values: { power: 1800, energyImport }, ts: clock.now() },
      });
    const lines = (msg: string) => logs.filter((l) => l.includes(`msg="${msg}"`));
    for (let i = 0; i < 3; i++) publish("x");
    expect(lines("datapoint invalid")).toEqual([
      expect.stringMatching(
        /level=warn .*device=plug capability=meter.power@1 key=energyImport error=/,
      ),
    ]);
    publish(12.5);
    publish(13);
    expect(lines("datapoint valid again")).toEqual([
      expect.stringMatching(/level=info .*device=plug capability=meter.power@1 key=energyImport$/),
    ]);
    publish("y");
    expect(lines("datapoint invalid")).toHaveLength(2);
    // Vergessen beim Entfernen: nach erneutem Anmelden gilt der nächste Fehler als neu
    store.untrack("plug");
    store.track(DEVICE, false);
    publish("z");
    expect(lines("datapoint invalid")).toHaveLength(3);
  });

  it("verwirft Werte einer Capability, die die Verbindung nicht hat", () => {
    const { store, logs, clock } = setup();
    store.track({ ...DEVICE, id: "truhe", provides: ["switch@1"] }, false);
    const ts = clock.now();
    store.publish("sim", {
      device: "truhe",
      capability: "meter.power@1",
      values: { power: 5 },
      ts,
    });
    store.publish("sim", { device: "truhe", capability: "switch@1", values: { on: true }, ts });
    expect(store.entries({ device: "truhe" }).map((e) => e.capability)).toEqual(["switch@1"]);
    expect(logs.some((l) => l.includes("truhe"))).toBe(true);
  });

  it("altert good → stale nach staleAfter, loggt einmal und meldet den Wechsel", () => {
    const { store, clock, logs, changes } = setup();
    store.start();
    store.publish("sim", {
      device: "plug",
      capability: "meter.power@1",
      values: { power: 5 },
      ts: clock.now(),
    });
    clock.advance(30_000);
    expect(store.entries()[0]?.quality).toBe("good");
    clock.advance(1_000);
    expect(store.entries()[0]?.quality).toBe("stale");
    clock.advance(10_000);
    expect(logs.filter((l) => l.includes("datapoint stale"))).toEqual([
      expect.stringContaining("device=plug capability=meter.power@1 age=31s"),
    ]);
    expect(changes.at(-1)?.[0]?.quality).toBe("stale");
    store.publish("sim", {
      device: "plug",
      capability: "meter.power@1",
      values: { power: 5 },
      ts: clock.now(),
    });
    expect(store.entries()[0]?.quality).toBe("good");
    store.stop();
  });

  it("Zeitpunkt der Messung: altert ab ts, Zukunft gilt als jetzt, Älteres überschreibt nicht", () => {
    const { store, clock } = setup();
    store.start();
    const publish = (power: number, ts: number) =>
      store.publish("sim", { device: "plug", capability: "meter.power@1", values: { power }, ts });
    publish(5, clock.now() - 25_000);
    expect(store.entries()[0]).toMatchObject({ value: 5, quality: "good" });
    clock.advance(6_000); // 31 s nach der Messung
    expect(store.entries()[0]?.quality).toBe("stale");
    publish(7, clock.now() + 60_000);
    expect(store.entries()[0]).toMatchObject({ value: 7, ts: clock.now(), quality: "good" });
    publish(9, clock.now() - 1_000);
    expect(store.entries()[0]?.value).toBe(7);
    store.stop();
  });

  it("setzt error bei Fehlerstatus des Geräts und wenn das Addon nicht läuft", () => {
    const { store, clock } = setup();
    store.publish("sim", {
      device: "plug",
      capability: "switch@1",
      values: { on: true },
      ts: clock.now(),
    });
    store.setStatus("sim", { device: "plug", state: "error", message: "timeout" });
    expect(store.entries()[0]?.quality).toBe("error");
    expect(store.statusOf("plug")).toEqual({ state: "error", message: "timeout" });
    store.setStatus("sim", { device: "plug", state: "ok", message: null });
    expect(store.entries()[0]?.quality).toBe("good");
    store.setOffline("sim", true);
    expect(store.entries()[0]?.quality).toBe("error");
  });

  it("filtert Ereignisse nach Gerät und Capability", () => {
    const entry = (device: string, capability: string) =>
      ({ device, capability, key: "x", value: 1, ts: 0, quality: "good" }) as DatapointEntry;
    const payload = { datapoints: [entry("a", "switch@1"), entry("b", "switch@1")] };
    expect(narrowDatapoints(payload, { device: "b" })).toEqual({
      datapoints: [payload.datapoints[1]],
    });
    expect(narrowDatapoints(payload, { capability: "battery@1" })).toBeUndefined();
  });
});

describe("Befehle", () => {
  function withCommands(onSend: (params: { args: { on: boolean } }) => void) {
    const parts = setup();
    const commands = new CommandService({
      ...parts,
      registry,
      datapoints: parts.store,
      send: async (_addon, params) => onSend(params as { args: { on: boolean } }),
    });
    const external: ExternalChange[] = [];
    commands.onExternalChange((change) => external.push(change));
    const publish = (on: boolean, ts = parts.clock.now()) =>
      parts.store.publish("sim", { device: "plug", capability: "switch@1", values: { on }, ts });
    return { ...parts, commands, external, publish };
  }

  it("ist bestätigt, sobald das Gerät den Zustand meldet", async () => {
    const ctx = withCommands(({ args }) => ctx.clock.setTimeout(() => ctx.publish(args.on), 500));
    ctx.publish(false);
    const result = ctx.commands.execute(DEVICE, "switch@1", "set", { on: true });
    await ctx.clock.advanceAsync(500);
    await expect(result).resolves.toEqual({ confirmed: true, ms: 500 });
    expect(ctx.external).toEqual([]);
  });

  it("läuft nach 15 s ohne passenden Zustand mit command-unconfirmed ab", async () => {
    const ctx = withCommands(() => undefined);
    ctx.publish(false);
    const result = ctx.commands.execute(DEVICE, "switch@1", "set", { on: true });
    const assertion = expect(result).rejects.toMatchObject({
      code: "command-unconfirmed",
      status: 504,
    });
    await ctx.clock.advanceAsync(15_000);
    await assertion;
  });

  it("lehnt unbekannte Befehle und ungültige Argumente ab", async () => {
    const ctx = withCommands(() => undefined);
    await expect(ctx.commands.execute(DEVICE, "switch@1", "toggle", {})).rejects.toMatchObject({
      code: "command-unknown",
    });
    await expect(
      ctx.commands.execute(DEVICE, "switch@1", "set", { on: "ja" }),
    ).rejects.toMatchObject({
      code: "command-invalid",
      details: { fields: { on: "must be a boolean" } },
    });
    await expect(
      ctx.commands.execute(DEVICE, "battery.control@1", "setMode", { mode: "hold" }),
    ).rejects.toMatchObject({ code: "command-unknown" });
  });

  it("erkennt einen externen Zustandswechsel, aber nicht Meldungen während oder vor einem Befehl", async () => {
    const ctx = withCommands(({ args }) => ctx.publish(args.on));
    ctx.publish(false);
    ctx.clock.advance(1000);
    const before = ctx.clock.now();
    await ctx.commands.execute(DEVICE, "switch@1", "set", { on: true });
    ctx.publish(false, before);
    expect(ctx.external).toEqual([]);
    ctx.clock.advance(1000);
    ctx.publish(true);
    expect(ctx.external).toEqual([]);
    ctx.publish(false);
    expect(ctx.external).toEqual([
      {
        device: "plug",
        capability: "switch@1",
        key: "on",
        from: true,
        to: false,
        ts: ctx.clock.now(),
      },
    ]);
    expect(ctx.logs.some((l) => l.includes("state changed externally"))).toBe(true);
  });
});
