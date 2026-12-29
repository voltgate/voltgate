import type {
  AppliedDirective,
  DatapointEntry,
  Quality,
  Site,
  SiteNode,
} from "@voltgate/sdk/schema";
import { FakeClock, flushPromises } from "@voltgate/sdk/testing";
import { describe, expect, it, vi } from "vitest";
import { ControlService, type DirectiveSource } from "../../src/control/service.js";
import type { CollectInput } from "../../src/control/strategies.js";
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
  const state = {
    heater: false,
    mode: "normal",
    modeQuality: "good" as Quality,
    control: true,
  };
  const entry = (device: string, capability: string, key: string, value: unknown) => ({
    ...{ device, capability, key, value, ts: clock.now() },
    quality: key === "mode" ? state.modeQuality : ("good" as const),
  });
  /** Weitere Datenpunkte (z. B. Wallboxen) */
  const extra: DatapointEntry[] = [];
  const entries = ({ device, capability }: { device?: string; capability?: string }) => {
    const all: DatapointEntry[] = [
      entry("zaehler", "meter.power@1", "power", 500),
      entry("heizstab", "switch@1", "on", state.heater),
      entry("heizstab", "meter.power@1", "power", state.heater ? 2000 : 0),
      entry("ess", "battery@1", "soc", 60),
      entry("ess", "battery@1", "power", 0),
      ...(state.control ? [entry("ess", "battery.control@1", "mode", state.mode)] : []),
      ...extra,
    ];
    return all.filter((e) => e.device === device && e.capability === capability);
  };
  const command = vi.fn(() => Promise.resolve({ confirmed: true, ms: 10 }));
  /** Capabilities je Verbindung (für „als ob erlaubt“) */
  const provides = new Map<string, readonly string[]>();
  const devices = {
    providesMap: () => provides,
    datapoints: { entries },
    command,
    list: () => [{ id: "zaehler", name: "Zähler" }],
    onExternalChange: () => () => undefined,
    isMismatched: () => false,
  };
  const directives: AppliedDirective[] = [];
  const collect = vi.fn(async (): Promise<AppliedDirective[]> => directives);
  const targets = new Set(["speicher"]);
  const strategies: DirectiveSource = { collect, storageTargets: () => new Set(targets) };
  const site: Site = { nodes: NODES };
  const lines: string[] = [];
  const log = (line: string) => void lines.push(line);
  const skipped = () => lines.filter((l) => l.includes('msg="command skipped"'));
  const logger = createLogger({
    ...{ level: "info", now: () => clock.now(), sink: { out: log, err: log } },
  });
  const service = new ControlService({
    ...{
      settings: new SettingsRepo(db),
      site: { get: () => site } as never,
    },
    ...{ devices: devices as never, events: new EventHub(logger), clock, strategies },
    timezone: () => "Europe/Berlin",
    logger,
  });
  service.saveConsumerSettings("heizstab", { nominalPower: 2000, onDelay: 0 });
  const cycle = async (ms = 10_000) => {
    await service.runCycle();
    clock.advance(ms);
  };
  /** Startphase (2 Zyklen) und Sperrzeit seit dem Start (60 s) */
  const warmUp = async () => {
    await cycle(30_000);
    await cycle(30_000);
  };
  return {
    ...{ service, directives, command, state, cycle, warmUp, collect, targets, site, clock },
    ...{ extra, skipped, provides },
  };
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
    // Ohne Vorgabe bleibt der Modus 60 s
    expect(service.decisions({})[0]?.batteries).toEqual([
      {
        ...{ storage: "speicher", mode: "hold", changed: false },
        reason: { key: "core.reason.batteryDirectiveMissing", params: { seconds: 10 } },
      },
    ]);
    for (let i = 0; i < 5; i++) await cycle();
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

  it("dry-run: loggt setMode der Vorgabe und die Rückkehr auf normal gegen den gemeldeten Modus", async () => {
    const { directives, warmUp, cycle, command, state, skipped, targets } = setup();
    await warmUp();
    directives.push(directive({ target: "speicher", kind: "battery-mode", value: "hold" }));
    await cycle();
    await cycle();
    expect(skipped()).toEqual([
      expect.stringMatching(
        /storage=speicher device=ess capability=battery.control@1 name=setMode mode=hold source=control dryRun=true$/,
      ),
    ]);
    // Das andere System hält den Speicher ebenfalls: nichts zu senden
    state.mode = "hold";
    await cycle();
    expect(skipped()).toHaveLength(1);
    // Nicht mehr geführt, gemeldet `hold`: Rückkehr auf normal, frühestens 60 s nach `hold`
    targets.clear();
    directives.length = 0;
    await cycle();
    expect(skipped()).toHaveLength(1);
    for (let i = 0; i < 3; i++) await cycle();
    expect(skipped()[1]).toMatch(/storage=speicher .*name=setMode mode=normal .*dryRun=true$/);
    expect(command).not.toHaveBeenCalled();
  });

  for (const reported of ["normal", "hold"]) {
    it(`dry-run, gemeldet ${reported}: geloggte Speicherbefehle im Abstand ≥ 60 s, auch ohne Strategie`, async () => {
      const { directives, warmUp, cycle, state, skipped, targets, clock } = setup();
      state.mode = reported;
      await warmUp();
      const times: number[] = [];
      for (let i = 0; i < 300; i++) {
        const before = skipped().length;
        // Wechsel zwischen `hold`, `normal` und „nicht geführt“
        directives.length = 0;
        targets.clear();
        if (i % 3 < 2) {
          targets.add("speicher");
          const value = i % 3 === 0 ? "hold" : "normal";
          directives.push(directive({ target: "speicher", kind: "battery-mode", value }));
        }
        const now = clock.now();
        await cycle(2000);
        if (skipped().length > before) times.push(now);
      }
      expect(times.length).toBeGreaterThan(1);
      for (let i = 1; i < times.length; i++)
        expect(times[i] - times[i - 1]).toBeGreaterThanOrEqual(60_000);
    });
  }

  it("ohne dry-run geht der Speichermodus als Befehl an das Gerät", async () => {
    const { service, directives, warmUp, cycle, command, state } = setup();
    service.saveSettings({ dryRun: false });
    await warmUp();
    directives.push(directive({ target: "speicher", kind: "battery-mode", value: "charge" }));
    await cycle();
    expect(command).toHaveBeenCalledWith(
      "ess",
      { capability: "battery.control@1", name: "setMode", args: { mode: "charge" } },
      { source: "control" },
    );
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

describe("ControlService: Grenzen der Wallbox im Abbild der Strategien", () => {
  /** Wallbox `id` am Gerät `device`; `phases` nur mit `charger.phases@1` */
  function wallbox(ctx: ReturnType<typeof setup>, id: string, phases?: number, quality = "good") {
    ctx.site.nodes = [...ctx.site.nodes, node(id, "consumer", id, "charger@1")];
    const values = {
      enabled: false,
      status: "connected",
      current: 6,
      minCurrent: 6,
      maxCurrent: 16,
    };
    const point = (capability: string, key: string, value: unknown) =>
      ({ device: id, capability, key, value, ts: ctx.clock.now(), quality }) as DatapointEntry;
    for (const [key, value] of Object.entries(values))
      ctx.extra.push(point("charger@1", key, value));
    if (phases !== undefined) ctx.extra.push(point("charger.phases@1", "phases", phases));
  }

  it("liefert Phasen und Leistungen, mit denen die Regelung rechnet", async () => {
    const ctx = setup();
    wallbox(ctx, "garage");
    wallbox(ctx, "carport", 1);
    wallbox(ctx, "hof", 3, "stale");
    ctx.service.saveConsumerSettings("garage", { maxPower: 6900 });
    await ctx.cycle();
    const [input] = ctx.collect.mock.calls[0] as unknown as [CollectInput];
    const chargerOf = (id: string) => input.consumers.find((c) => c.id === id)?.charger;
    // Ohne charger.phases@1 3 Phasen; maxPower 6900 W begrenzt auf 10 A
    expect(chargerOf("garage")).toEqual({ phases: 3, minPower: 4140, maxPower: 6900 });
    expect(chargerOf("carport")).toEqual({ phases: 1, minPower: 1380, maxPower: 3680 });
    expect(chargerOf("hof")).toBeNull();
    expect(chargerOf("heizstab")).toBeNull();
  });
});

describe("ControlService: Schwelle und Speichermodus für den Ausblick", () => {
  it("Schwelle wie in der Verteilung: Nennleistung × Sonnenanteil, Wallbox aus dem Abbild", async () => {
    const ctx = setup();
    ctx.service.saveConsumerSettings("heizstab", { nominalPower: 2000, sunShare: 60 });
    expect(ctx.service.threshold("heizstab")).toEqual({
      ...{ watts: 1200, need: 2000, sunShare: 60, basis: "nominal" },
    });
    ctx.site.nodes = [...ctx.site.nodes, node("garage", "consumer", "garage", "charger@1")];
    const point = (key: string, value: number) =>
      ({ device: "garage", capability: "charger@1", key, value, ts: 0, quality: "good" }) as const;
    ctx.extra.push(point("minCurrent", 8));
    await ctx.cycle();
    expect(ctx.service.threshold("garage")).toMatchObject({ watts: 5520, basis: "charger" });
    expect(ctx.service.threshold("weg")).toBeNull();
  });

  it("Speichermodus nur, solange eine Strategie ihn führt", async () => {
    const { service, directives, warmUp, cycle, targets } = setup();
    expect(service.batteryDecision("speicher")).toBeNull();
    await warmUp();
    directives.push(directive({ target: "speicher", kind: "battery-mode", value: "hold" }));
    await cycle();
    expect(service.batteryDecision("speicher")).toEqual({ mode: "hold", reason });
    targets.clear();
    directives.length = 0;
    await cycle();
    expect(service.batteryDecision("speicher")).toBeNull();
  });
});

describe("ControlService: Eintrag „als ob erlaubt“ für die Vorschau", () => {
  /** Wallbox an der Verbindung `id`; ohne Erlaubnis steht sie als `meter.power@1` im Baum */
  function charger(ctx: ReturnType<typeof setup>, id: string, switchable: boolean) {
    const capability = switchable ? "charger@1" : "meter.power@1";
    ctx.site.nodes = [...ctx.site.nodes, node(id, "consumer", id, capability)];
    ctx.provides.set(id, ["charger@1", "meter.power@1"]);
    const values = { enabled: false, status: "connected", minCurrent: 6, maxCurrent: 16 };
    for (const [key, value] of Object.entries(values))
      ctx.extra.push({ device: id, capability: "charger@1", key, value, ts: 0, quality: "good" });
  }

  const consumersOf = (ctx: ReturnType<typeof setup>) =>
    (ctx.collect.mock.calls.at(-1) as unknown as [CollectInput])[0].consumers;

  it("Wallbox ohne Erlaubnis: Art charger mit Grenzen wie mit Erlaubnis, Regelung weiter meter", async () => {
    const ctx = setup();
    charger(ctx, "garage", true);
    charger(ctx, "carport", false);
    await ctx.cycle();
    const real = consumersOf(ctx).find((each) => each.id === "garage");
    expect(ctx.service.previewConsumer("garage")).toEqual(real);
    expect(consumersOf(ctx).find((each) => each.id === "carport")?.kind).toBe("meter");
    expect(ctx.service.previewConsumer("carport")).toMatchObject({
      ...{ id: "carport", kind: "charger", reachable: true },
      charger: { phases: 3, minPower: 4140, maxPower: 11040 },
    });
    expect(ctx.service.threshold("carport")).toBeNull();
    expect(ctx.service.previewThreshold("carport")).toMatchObject({
      ...{ need: 4140, basis: "charger" },
    });
    await ctx.cycle();
    expect(consumersOf(ctx).find((each) => each.id === "carport")?.kind).toBe("meter");
  });

  it("Schalter ohne Erlaubnis: Art switch; Unbekannte null", async () => {
    const ctx = setup();
    ctx.site.nodes = [...ctx.site.nodes, node("lampe", "consumer", "lampe", "meter.power@1")];
    ctx.provides.set("lampe", ["switch@1", "meter.power@1"]);
    await ctx.cycle();
    expect(ctx.service.previewConsumer("lampe")).toMatchObject({ kind: "switch", charger: null });
    expect(ctx.service.previewConsumer("heizstab")).toEqual(
      consumersOf(ctx).find((each) => each.id === "heizstab"),
    );
    expect(ctx.service.previewConsumer("weg")).toBeNull();
    expect(ctx.service.previewThreshold("weg")).toBeNull();
  });
});

describe("ControlService: Rückkehr der Speicher auf normal", () => {
  const setModeNormal = [
    "ess",
    { capability: "battery.control@1", name: "setMode", args: { mode: "normal" } },
    { source: "control" },
  ];

  async function live(mode = "charge") {
    const ctx = setup();
    ctx.service.saveSettings({ dryRun: false });
    ctx.state.mode = mode;
    return ctx;
  }

  it("setzt einen nicht geführten Speicher auf normal, auch in der Startphase", async () => {
    const { command, cycle, targets } = await live();
    targets.clear();
    await cycle();
    expect(command.mock.calls).toEqual([setModeNormal]);
  });

  it("setzt ohne Netzanschluss im Baum auch geführte Speicher auf normal", async () => {
    const { command, cycle, site } = await live();
    site.nodes = NODES.filter((n) => n.type !== "grid").map((n) => ({ ...n, parent: null }));
    await cycle();
    expect(command.mock.calls).toEqual([setModeNormal]);
  });

  it("geht beim Wechsel in den Schattenbetrieb genau einmal auf normal", async () => {
    const { service, command, warmUp, cycle } = await live("hold");
    await warmUp();
    command.mockClear();
    service.saveSettings({ dryRun: true });
    await cycle();
    await cycle();
    expect(command.mock.calls).toEqual([setModeNormal]);
  });

  it("sendet nichts aus einem Zyklus, in dem der Schattenbetrieb beginnt", async () => {
    const { service, command, warmUp, cycle, collect, directives } = await live("normal");
    await warmUp();
    directives.push(directive({ target: "speicher", kind: "battery-mode", value: "charge" }));
    collect.mockImplementationOnce(async () => {
      service.saveSettings({ dryRun: true });
      return directives;
    });
    await cycle();
    await cycle();
    // Kein `setMode charge`; der Speicher meldete `normal`, also auch kein Zurücksetzen
    expect(command).not.toHaveBeenCalled();
  });

  it("schickt Speichern ohne battery.control@1 keinen Befehl", async () => {
    const { command, cycle, targets, state } = await live();
    targets.clear();
    state.control = false;
    await cycle();
    expect(command).not.toHaveBeenCalled();
  });

  it("ein Zyklus ohne Vorgabe sendet nichts, erst nach 60 s geht der Speicher auf normal", async () => {
    const { command, warmUp, cycle, directives, state } = await live("normal");
    await warmUp();
    directives.push(directive({ target: "speicher", kind: "battery-mode", value: "charge" }));
    await cycle();
    state.mode = "charge";
    directives.length = 0;
    command.mockClear();
    // Zyklen nach 10–50 s ohne Vorgabe: der Modus bleibt
    for (let i = 0; i < 5; i++) await cycle();
    expect(command).not.toHaveBeenCalled();
    await cycle();
    expect(command.mock.calls).toEqual([setModeNormal]);
  });

  it("schickt nichts bei einem Modus mit Qualität error", async () => {
    const { command, cycle, targets, state } = await live();
    targets.clear();
    state.modeQuality = "error";
    await cycle();
    expect(command).not.toHaveBeenCalled();
  });
});

describe("ControlService.shutdown", () => {
  const setMode = (mode: string, source = "control") => [
    "ess",
    { capability: "battery.control@1", name: "setMode", args: { mode } },
    { source },
  ];

  it("wartet auf laufende Befehle, dann setMode normal; Verbraucher bekommen nichts", async () => {
    const { service, command, warmUp, cycle, directives, state } = setup();
    service.saveSettings({ dryRun: false });
    await warmUp();
    let finish = () => undefined as void;
    command.mockImplementationOnce(
      () => new Promise((resolve) => (finish = () => resolve({ confirmed: true, ms: 1 }))),
    );
    directives.push(directive({ target: "speicher", kind: "battery-mode", value: "charge" }));
    await cycle();
    expect(command.mock.calls).toEqual([setMode("charge")]);
    state.mode = "charge";
    const done = service.shutdown();
    await flushPromises();
    expect(command).toHaveBeenCalledTimes(1);
    finish();
    await done;
    expect(command.mock.calls).toEqual([setMode("charge"), setMode("normal", "shutdown")]);
  });

  it("sendet im Schattenbetrieb nichts", async () => {
    const { service, command, state } = setup();
    state.mode = "charge";
    await service.shutdown();
    expect(command).not.toHaveBeenCalled();
  });

  it("ein Speicher ohne Bestätigung verzögert höchstens um den Timeout", async () => {
    const { service, command, state, clock } = setup();
    service.saveSettings({ dryRun: false });
    state.mode = "hold";
    command.mockImplementationOnce(() => new Promise(() => undefined));
    let finished = false;
    const done = service.shutdown().then(() => (finished = true));
    await flushPromises();
    expect(command.mock.calls).toEqual([setMode("normal", "shutdown")]);
    clock.advance(14_999);
    await flushPromises();
    expect(finished).toBe(false);
    clock.advance(1);
    await done;
    expect(finished).toBe(true);
  });
});
