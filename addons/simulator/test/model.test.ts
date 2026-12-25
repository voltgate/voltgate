import { FakeClock } from "@voltgate/sdk/testing";
import { describe, expect, it } from "vitest";
import {
  newEnergy,
  Plant,
  type BatteryMember,
  type ChargerMember,
  type SwitchMember,
} from "../src/model.js";
import { pvShare } from "../src/profiles.js";

const base = (id: string) => ({ id, power: 0, energy: newEnergy() });

function plantWithEverything() {
  const plant = new Plant();
  plant.add({ ...base("grid"), kind: "grid" });
  plant.add({ ...base("pv"), kind: "pv", kwp: 10, weather: null });
  plant.add({ ...base("house"), kind: "house", baseLoad: 400 });
  const battery = plant.add<BatteryMember>({
    ...base("battery"),
    ...{ kind: "battery", capacity: 10_000, maxPower: 5000, soc: 50, mode: "normal" },
    reserveSoc: 0,
  });
  const charger = plant.add<ChargerMember>({
    ...base("charger"),
    ...{ kind: "charger", connected: true, enabled: true, current: 16, maxCurrent: 16, phases: 3 },
    ...{ remaining: 20_000, status: "idle" },
  });
  plant.add({ ...base("plug-1"), kind: "switch", on: true, rated: 2000, manual: false });
  const plug2 = plant.add<SwitchMember>({
    ...base("plug-2"),
    kind: "switch",
    on: false,
    rated: 1500,
    manual: true,
  });
  return { plant, battery, charger, plug2 };
}

describe("Anlagenmodell", () => {
  it("hält über einen simulierten Tag die Energiebilanz (Netz + PV + Batterie = Verbrauch)", () => {
    const start = new Date(2026, 5, 21, 0, 0, 0).getTime();
    const clock = new FakeClock(start);
    const { plant, battery, charger, plug2 } = plantWithEverything();
    let maxPv = 0;
    for (let minute = 1; minute <= 24 * 60; minute++) {
      clock.advance(60_000);
      if (minute === 12 * 60) plug2.on = true;
      if (minute === 14 * 60) battery.mode = "hold";
      if (minute === 22 * 60) battery.mode = "charge";
      const { grid, pv, battery: battPower, loads } = plant.step(clock.now(), 60);
      expect(Math.abs(grid + pv + battPower - loads)).toBeLessThanOrEqual(1);
      expect(battery.soc).toBeGreaterThanOrEqual(0);
      expect(battery.soc).toBeLessThanOrEqual(100);
      maxPv = Math.max(maxPv, pv);
    }
    expect(maxPv).toBeGreaterThan(8000);
    expect(charger.remaining).toBeCloseTo(0, 6);
    expect(charger.status).toBe("complete");
    expect(plant.get("grid")?.energy.import).toBeGreaterThan(0);
    expect(plant.get("grid")?.energy.export).toBeGreaterThan(0);
  });

  it("liefert nachts keine PV und bei Wolken weniger als bei Sonne", () => {
    const night = new Date(2026, 5, 21, 2, 0).getTime();
    const noon = new Date(2026, 5, 21, 13, 0).getTime();
    expect(pvShare(night, "sunny")).toBe(0);
    expect(pvShare(noon, "cloudy")).toBeLessThan(pvShare(noon, "sunny"));
    expect(pvShare(noon, "sunny")).toBeCloseTo(0.85, 2);
  });

  it("begrenzt die Batterie auf maxPower und den Ladestand", () => {
    const plant = new Plant();
    const battery = plant.add<BatteryMember>({
      ...base("b"),
      ...{ kind: "battery", capacity: 1000, maxPower: 3000, soc: 1, mode: "normal" },
      reserveSoc: 0,
    });
    plant.add({ ...base("h"), kind: "house", baseLoad: 5000 });
    const balance = plant.step(new Date(2026, 5, 21, 2, 0).getTime(), 60);
    expect(balance.battery).toBeCloseTo(600, 6);
    expect(battery.soc).toBeCloseTo(0, 6);
  });

  it("entlädt im Normalbetrieb nicht unter die Reserve", () => {
    const plant = new Plant();
    const battery = plant.add<BatteryMember>({
      ...base("b"),
      ...{ kind: "battery", capacity: 10_000, maxPower: 5000, soc: 21, mode: "normal" },
      reserveSoc: 20,
    });
    plant.add({ ...base("h"), kind: "house", baseLoad: 5000 });
    const night = new Date(2026, 5, 21, 2, 0).getTime();
    plant.step(night, 3600);
    expect(battery.soc).toBeCloseTo(20, 6);
    plant.step(night + 3_600_000, 3600);
    expect(battery.soc).toBeCloseTo(20, 6);
    expect(battery.power).toBe(0);
  });
});
