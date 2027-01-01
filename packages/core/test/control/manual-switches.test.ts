import type { Decision, SiteNode } from "@voltgate/sdk/schema";
import { FakeClock } from "@voltgate/sdk/testing";
import { describe, expect, it, vi } from "vitest";
import { consumersOf } from "../../src/control/consumers.js";
import { ControlStore } from "../../src/control/control-store.js";
import { DecisionLog } from "../../src/control/decision-log.js";
import { REVERT_INTERVAL_MS } from "../../src/control/manual-override.js";
import { ManualSwitches } from "../../src/control/manual-switches.js";
import { CommandWriter } from "../../src/control/write.js";
import { openDatabase } from "../../src/db/database.js";
import { migrate } from "../../src/db/migrate.js";
import { VOLTGATE_MIGRATIONS } from "../../src/db/migrations/voltgate/index.js";
import { SettingsRepo } from "../../src/db/settings-repo.js";
import type { ExternalChange } from "../../src/devices/commands.js";
import { createLogger } from "../../src/logger.js";

const NODES: SiteNode[] = [
  {
    ...{ id: "plug", type: "consumer", name: "Plug", parent: "netz", settings: {} },
    ...{ device: "steckdose", capability: "switch@1" },
  },
  {
    ...{ id: "carport", type: "consumer", name: "Carport", parent: "netz", settings: {} },
    ...{ device: "wallbox", capability: "charger@1" },
  },
];

function setup(onManual = "ignore", db = freshDb()) {
  const clock = new FakeClock();
  const store = new ControlStore(new SettingsRepo(db));
  store.saveSettings({ dryRun: false });
  store.saveConsumerSettings("plug", { onManual });
  const lines: string[] = [];
  const sink = { out: (l: string) => void lines.push(l), err: (l: string) => void lines.push(l) };
  const logger = createLogger({ level: "info", now: () => clock.now(), sink });
  const log = new DecisionLog();
  const writer = new CommandWriter(vi.fn(), logger, {
    ...{ clock, entries: () => [] },
    onPhaseAbort: () => undefined,
  });
  const box: { current: number | null } = { current: 6 };
  const manual = new ManualSwitches({
    ...{ store, writer, log, clock, logger },
    consumers: () => consumersOf(NODES, store),
    last: () => ({
      cycle: 1,
      inputs: { grid: 0, pv: null, battery: null, reserve: 0, available: null },
    }),
    changed: () => undefined,
    timezone: () => "Europe/Berlin",
    chargerCurrent: (device) => (device === "wallbox" ? box.current : null),
  });
  const charger = (key: "enabled" | "current", to: boolean | number) =>
    manual.onChange({
      ...{ device: "wallbox", capability: "charger@1", key },
      ...{ from: null, to, ts: clock.now() },
    });
  const change = (to: boolean) => {
    const external: ExternalChange = {
      ...{ device: "steckdose", capability: "switch@1", key: "on" },
      ...{ from: !to, to, ts: clock.now() },
    };
    manual.onChange(external);
  };
  const lastReason = () => log.list({})[0]?.decisions[0]?.reason;
  return { clock, store, manual, change, charger, box, lines, lastReason, db };
}

function freshDb() {
  const db = openDatabase(":memory:");
  migrate(db, VOLTGATE_MIGRATIONS);
  return db;
}

/** Die Regelung entscheidet „aus“; das Gerät ist an */
const smartOff: Decision[] = [
  {
    consumer: "plug",
    action: "off",
    changed: false,
    reason: { key: "core.reason.waitingSurplus" },
  },
];
const always = () => true;

describe("ManualSwitches: ignorieren", () => {
  it("schaltet einmal zurück, bis das Gerät den Zustand meldet", () => {
    const { manual, change, lastReason } = setup();
    change(true);
    expect(lastReason()?.key).toBe("core.reason.manualIgnored");
    const smartOn: Decision[] = [{ ...smartOff[0], action: "on" }];
    expect(manual.revert(smartOn, always, always)[0]).toMatchObject({
      action: "off",
      changed: true,
      reason: { key: "core.reason.manualIgnored" },
    });
    // Das Gerät meldet „aus“: die Rückschaltung ist erledigt
    expect(manual.revert(smartOn, () => false, always)[0]).toEqual(smartOn[0]);
    expect(manual.revert(smartOn, always, always)[0]).toEqual(smartOn[0]);
  });

  it("ein zweiter Wechsel innerhalb von 10 min wird zu „Modus mit Ablauf“, danach wieder Rückschaltung", () => {
    const { clock, store, change, lines, lastReason } = setup();
    change(true);
    clock.advance(REVERT_INTERVAL_MS - 1000);
    change(true);
    expect(lastReason()).toMatchObject({ key: "core.reason.manualRevertLimit" });
    expect(lastReason()?.params?.time).toMatch(/^\d\d:\d\d$/);
    expect(store.manual("plug")).toMatchObject({ mode: "on" });
    expect(lines.join("\n")).toMatch(
      /level=warn msg="manual revert limit" consumer=plug policy=ignore/,
    );
    store.setManual("plug", null);
    clock.advance(1000);
    change(false);
    expect(lastReason()?.key).toBe("core.reason.manualIgnored");
  });

  it("die Zeit der Rückschaltung übersteht einen neuen ControlStore", () => {
    const first = setup();
    first.change(true);
    const second = setup("ignore", first.db);
    second.clock.advance(first.clock.now() - second.clock.now() + 60_000);
    second.change(true);
    expect(second.lastReason()?.key).toBe("core.reason.manualRevertLimit");
    expect(second.store.revertTimes()).toEqual(new Map([["plug", first.clock.now()]]));
  });

  it("schaltet auch innerhalb der Mindestlaufzeit (60 s) zurück", () => {
    const { manual, change } = setup();
    change(true);
    // Das Gerät läuft erst seit der Handschaltung: die Verteilung hält es wegen der Mindestlaufzeit
    const held: Decision[] = [
      { ...smartOff[0], action: "on", reason: { key: "core.reason.minRuntime" } },
    ];
    expect(manual.revert(held, always, always)[0]).toMatchObject({
      action: "off",
      changed: true,
      reason: { key: "core.reason.manualIgnored" },
    });
  });

  it.each(["circuitLimit", "circuitLimitHold", "circuitUnmeasured", "batteryUnmeasured"])(
    "schaltet bei `%s` nicht auf „an“ zurück; die Rückschaltung entfällt",
    (key) => {
      const { manual, change } = setup();
      change(false);
      const never = () => false;
      const held: Decision[] = [{ ...smartOff[0], reason: { key: `core.reason.${key}` } }];
      expect(manual.revert(held, never, always)).toEqual(held);
      expect(manual.revert(smartOff, never, always)).toEqual(smartOff);
    },
  );

  it("schaltet einen nicht erreichbaren Verbraucher nicht zurück", () => {
    const { manual, change } = setup();
    change(true);
    expect(manual.revert(smartOff, always, () => false)).toEqual(smartOff);
    // Die Rückschaltung ist verworfen, auch wenn das Gerät wieder erreichbar ist
    expect(manual.revert(smartOff, always, always)).toEqual(smartOff);
  });

  it("protokolliert im dry-run nur", () => {
    const { store, manual, change, lastReason } = setup();
    store.saveSettings({ dryRun: true });
    change(true);
    expect(lastReason()?.key).toBe("core.reason.manualDryRun");
    expect(store.revertTimes().size).toBe(0);
    expect(manual.revert(smartOff, always, always)).toEqual(smartOff);
  });
});

describe("ManualSwitches: Modus mit Ablauf und behalten", () => {
  it("expire setzt den Modus bis expireAt, unabhängig von früheren Rückschaltungen", () => {
    const { store, change, lastReason } = setup("expire");
    change(true);
    expect(lastReason()?.key).toBe("core.reason.manualExpire");
    change(false);
    expect(lastReason()?.key).toBe("core.reason.manualEnded");
    expect(store.manual("plug")).toBeNull();
  });

  it("keep behält den Modus ohne Ende", () => {
    const { store, change, lastReason } = setup("keep");
    change(true);
    expect(lastReason()?.key).toBe("core.reason.manualKeep");
    expect(store.manual("plug")).toMatchObject({ mode: "on", until: null });
  });
});

describe("ManualSwitches: Strom der Wallbox", () => {
  it("„An“ merkt sich den Strom am Gerät, eine spätere Änderung gilt als neue Obergrenze", () => {
    const { store, charger, lines } = setup();
    charger("enabled", true);
    expect(store.manual("carport")).toMatchObject({ mode: "on", until: null, current: 6 });
    charger("current", 10);
    expect(store.manual("carport")).toMatchObject({ mode: "on", until: null, current: 10 });
    expect(lines.join("\n")).toMatch(/level=info msg="manual current" consumer=carport current=10/);
    store.setMode("carport", "on");
    expect(store.manual("carport")).toBeNull();
  });

  it("ohne gültigen Messwert und bei „Aus“ ohne Strom", () => {
    const { store, charger, box } = setup();
    box.current = null;
    charger("enabled", true);
    expect(store.manual("carport")).not.toHaveProperty("current");
    box.current = 6;
    charger("enabled", false);
    expect(store.manual("carport")).not.toHaveProperty("current");
    charger("current", 10);
    expect(store.manual("carport")).not.toHaveProperty("current");
  });

  it("ohne Handschaltung und im dry-run ändert der Strom am Gerät nichts", () => {
    const { store, charger } = setup();
    charger("current", 10);
    expect(store.manual("carport")).toBeNull();
    charger("enabled", true);
    store.saveSettings({ dryRun: true });
    charger("current", 12);
    expect(store.manual("carport")).toMatchObject({ current: 6 });
  });
});
