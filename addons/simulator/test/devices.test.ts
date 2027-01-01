import { createTestDeviceContext, FakeClock } from "@voltgate/sdk/testing";
import type { SettingValues } from "@voltgate/sdk/worker";
import { describe, expect, it } from "vitest";
import { deviceTypes } from "../src/devices.js";
import { Simulation } from "../src/simulation.js";

const NOON = Date.parse("2026-06-10T12:00:00+02:00");

const startEss = (config: SettingValues) => startDevice("sim-ess", config);

async function startDevice(name: string, config: SettingValues) {
  const clock = new FakeClock(NOON);
  const simulation = new Simulation(clock);
  const ctx = createTestDeviceContext({ clock, id: "ess", type: name });
  const type = deviceTypes(() => simulation)[name];
  const handle = await type.create(ctx, config);
  await handle.start?.();
  return { simulation, ctx, handle };
}

describe("sim-ess", () => {
  it("meldet PV-Leistung und Batteriewerte über eine Verbindung", async () => {
    const config = {
      kwp: 8,
      profile: "sunny",
      capacity: 12000,
      soc: 40,
      maxPower: 4000,
      reserveSoc: 15,
    };
    const { simulation, ctx, handle } = await startEss(config);
    expect(ctx.latest("meter.power@1").power).toBeGreaterThan(0);
    expect(ctx.latest("battery@1")).toMatchObject({ soc: 40, capacity: 12000, reserveSoc: 15 });
    expect(ctx.latest("battery.control@1")).toEqual({ mode: "normal" });
    // PV und Batterie sind zwei Mitglieder der Anlage, die PV zählt für die Prognose
    expect(simulation.plant.size).toBe(2);
    expect(simulation.plant.pvKwp).toBe(8);
    await handle.stop?.();
    expect(simulation.plant.size).toBe(0);
  });

  it("nimmt battery.control@1 an und meldet den Modus", async () => {
    const { ctx, handle } = await startEss({ profile: "sunny" });
    await handle.command?.("battery.control@1", "setMode", { mode: "hold" });
    expect(ctx.latest("battery.control@1")).toEqual({ mode: "hold" });
    await handle.stop?.();
  });

  it("Fehlermodus zur Laufzeit gilt für das ganze Gerät", async () => {
    const { simulation, ctx, handle } = await startEss({ profile: "sunny" });
    simulation.faults.set("ess", "timeout");
    simulation.refresh();
    expect(ctx.statuses.at(-1)?.state).toBe("error");
    expect(() => handle.command?.("battery.control@1", "setMode", { mode: "hold" })).toThrow(
      "simulator.error.timeout",
    );
    await handle.stop?.();
  });
});

describe("sim-battery", () => {
  it("meldet die Phasen des Anschlusses nur mit Auswahl", async () => {
    const phasesOf = async (config: SettingValues) =>
      (await startDevice("sim-battery", config)).ctx.latest("battery@1").phases;
    expect(await phasesOf({})).toBeUndefined();
    expect(await phasesOf({ phases: "1" })).toBe(1);
    expect(await phasesOf({ phases: "3" })).toBe(3);
  });
});
