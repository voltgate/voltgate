import type { AppliedDirective, DatapointEntry, Site, SiteNode } from "@voltgate/sdk/schema";
import { FakeClock } from "@voltgate/sdk/testing";
import { describe, expect, it, vi } from "vitest";
import { ControlService, type DirectiveSource } from "../../src/control/service.js";
import { openDatabase } from "../../src/db/database.js";
import { migrate } from "../../src/db/migrate.js";
import { VOLTGATE_MIGRATIONS } from "../../src/db/migrations/voltgate/index.js";
import { SettingsRepo } from "../../src/db/settings-repo.js";
import { createLogger } from "../../src/logger.js";
import { EventHub } from "../../src/server/events.js";

const node = (
  id: string,
  type: SiteNode["type"],
  device: string,
  capability: string,
): SiteNode => ({
  ...{ id, type, name: id, parent: type === "grid" ? null : "netz", settings: {} },
  ...{ device, capability },
});

const NODES: SiteNode[] = [
  node("netz", "grid", "zaehler", "meter.power@1"),
  node("heizstab", "consumer", "heizstab", "switch@1"),
  node("speicher", "storage", "ess", "battery@1"),
];

const reason = { key: "strategy-x.reason.go" };

function directive(extra: Partial<AppliedDirective>): AppliedDirective {
  return {
    ...{ target: "heizstab", kind: "force-on", until: Date.UTC(2027, 0, 1), reason },
    ...{ addon: "strategy-x", strategy: "x", name: "strategy-x.name" },
    ...extra,
  };
}

function setup() {
  const clock = new FakeClock();
  const db = openDatabase(":memory:");
  migrate(db, VOLTGATE_MIGRATIONS);
  const state = { heater: false, mode: "normal" };
  const entry = (device: string, capability: string, key: string, value: unknown) => ({
    ...{ device, capability, key, value, ts: clock.now(), quality: "good" as const },
  });
  const entries = ({ device, capability }: { device?: string; capability?: string }) => {
    const all: DatapointEntry[] = [
      entry("zaehler", "meter.power@1", "power", 500),
      entry("heizstab", "switch@1", "on", state.heater),
      entry("heizstab", "meter.power@1", "power", state.heater ? 2000 : 0),
      entry("ess", "battery@1", "soc", 60),
      entry("ess", "battery@1", "power", 0),
      entry("ess", "battery.control@1", "mode", state.mode),
    ];
    return all.filter((e) => e.device === device && e.capability === capability);
  };
  const command = vi.fn(() => Promise.resolve({ confirmed: true, ms: 10 }));
  const devices = {
    datapoints: { entries },
    command,
    list: () => [{ id: "zaehler", name: "Zähler" }],
    onExternalChange: () => () => undefined,
  };
  const directives: AppliedDirective[] = [];
  const collect = vi.fn(async (): Promise<AppliedDirective[]> => directives);
  const strategies: DirectiveSource = { collect, storageTargets: () => new Set(["speicher"]) };
  const site: Site = { nodes: NODES };
  const service = new ControlService({
    ...{
      settings: new SettingsRepo(db),
      site: { get: () => site } as never,
    },
    ...{ devices: devices as never, events: new EventHub(), clock, strategies },
    logger: createLogger({ level: "info", now: () => clock.now(), sink: { out() {}, err() {} } }),
  });
  service.saveConsumerSettings("heizstab", { nominalPower: 2000, onDelay: 0 });
  const cycle = async () => {
    await service.runCycle();
    clock.advance(10_000);
  };
  const warmUp = async () => {
    await cycle();
    await cycle();
  };
  return { service, directives, command, state, cycle, warmUp, collect };
}

describe("ControlService mit Strategien", () => {
  it("übernimmt Vorgabe und Begründung, zeigt sie im Status und im Log", async () => {
    const { service, directives, warmUp, cycle } = setup();
    await warmUp();
    directives.push(directive({}));
    await cycle();
    const [entry] = service.decisions({});
    expect(entry?.decisions[0]).toMatchObject({ consumer: "heizstab", action: "on", reason });
    expect(entry?.directives).toEqual([
      expect.objectContaining({ target: "heizstab", addon: "strategy-x" }),
    ]);
    expect(service.consumers().consumers[0]).toMatchObject({
      on: true,
      reason,
      directive: expect.objectContaining({ kind: "force-on", name: "strategy-x.name" }),
    });
  });

  it("Modus off des Nutzers schlägt die Vorgabe", async () => {
    const { service, directives, warmUp, cycle } = setup();
    await warmUp();
    directives.push(directive({}));
    service.setMode("heizstab", "off");
    await cycle();
    expect(service.decisions({})[0]?.decisions[0]).toMatchObject({
      action: "off",
      reason: { key: "core.reason.modeOff" },
    });
    expect(service.consumers().consumers[0]?.directive).toBeNull();
  });

  it("Speicher: Vorgabe `hold`, ohne Vorgabe `normal`; im dry-run ohne Befehle", async () => {
    const { service, directives, warmUp, cycle, command } = setup();
    await warmUp();
    directives.push(directive({ target: "speicher", kind: "battery-mode", value: "hold" }));
    await cycle();
    expect(service.decisions({})[0]?.batteries).toEqual([
      { storage: "speicher", mode: "hold", changed: true, reason },
    ]);
    directives.length = 0;
    await cycle();
    expect(service.decisions({})[0]?.batteries).toEqual([
      {
        storage: "speicher",
        mode: "normal",
        changed: true,
        reason: { key: "core.reason.batteryNormal" },
      },
    ]);
    expect(command).not.toHaveBeenCalled();
  });

  it("ohne dry-run geht der Speichermodus als Befehl an das Gerät", async () => {
    const { service, directives, warmUp, cycle, command, state } = setup();
    service.saveSettings({ dryRun: false });
    await warmUp();
    directives.push(directive({ target: "speicher", kind: "battery-mode", value: "charge" }));
    await cycle();
    expect(command).toHaveBeenCalledWith("ess", {
      capability: "battery.control@1",
      name: "setMode",
      args: { mode: "charge" },
    });
    state.mode = "charge";
    command.mockClear();
    await cycle();
    expect(command).not.toHaveBeenCalledWith("ess", expect.anything());
  });

  it("ein Fehler der Strategien kostet nur die Vorgaben, die Regelung läuft weiter", async () => {
    const { service, warmUp, cycle, collect } = setup();
    await warmUp();
    collect.mockRejectedValueOnce(new Error("kaputt"));
    await cycle();
    expect(service.decisions({})[0]?.decisions[0]).toMatchObject({
      reason: { key: "core.reason.waitingSurplus" },
    });
  });
});
