import type { ConsumerList, DatapointEntry, Quality, Site, SiteNode } from "@voltgate/sdk/schema";
import { FakeClock } from "@voltgate/sdk/testing";
import { describe, expect, it, vi } from "vitest";
import { ControlService } from "../../src/control/service.js";
import type { ExternalChange } from "../../src/devices/commands.js";
import { openDatabase } from "../../src/db/database.js";
import { migrate } from "../../src/db/migrate.js";
import { VOLTGATE_MIGRATIONS } from "../../src/db/migrations/voltgate/index.js";
import { SettingsRepo } from "../../src/db/settings-repo.js";
import { createLogger, type CoreLogLevel } from "../../src/logger.js";
import { EventHub } from "../../src/server/events.js";

/** Ursprung der Befehle der Regelung */
const CONTROL = { source: "control" };

const node = (id: string, type: SiteNode["type"], extra: Partial<SiteNode> = {}): SiteNode => ({
  id,
  type,
  name: id,
  parent: type === "grid" ? null : "netz",
  settings: {},
  ...extra,
});

const NODES: SiteNode[] = [
  node("netz", "grid", { device: "zaehler", capability: "meter.power@1" }),
  node("trockner", "consumer", { device: "steckdose", capability: "switch@1" }),
  node("pumpe", "consumer", { device: "pumpe", capability: "switch@1" }),
];

/** Datenpunkte zum Ändern; `grid` liefert eine Funktion, damit ein Test den Wert mitten im Zyklus ändert */
class Datapoints {
  grid: () => number = () => -2000;
  readonly switches = new Map([
    ["steckdose", false],
    ["pumpe", false],
  ]);
  /** Werte weiterer Geräte: `<device> <capability>` → Datenpunkte, z. B. einer Wallbox */
  readonly values = new Map<string, Record<string, unknown>>();
  /** Qualität und Zeitstempel pro Gerät (Standard: `good`, jetzt) */
  readonly quality = new Map<string, Quality>();
  readonly ts = new Map<string, number>();

  constructor(private readonly clock: FakeClock) {}

  entries = ({
    device,
    capability,
  }: {
    device?: string;
    capability?: string;
  }): DatapointEntry[] => {
    const entry = (key: string, value: unknown) => ({
      device: device ?? "",
      capability: capability ?? "",
      key,
      value,
      ts: this.ts.get(device ?? "") ?? this.clock.now(),
      quality: this.quality.get(device ?? "") ?? "good",
    });
    const values = this.values.get(`${device} ${capability}`);
    if (values) return Object.entries(values).map(([key, value]) => entry(key, value));
    if (device === "zaehler" && capability === "meter.power@1")
      return [entry("power", this.grid())];
    const on = this.switches.get(device ?? "");
    if (on === undefined) return [];
    if (capability === "switch@1") return [entry("on", on)];
    return capability === "meter.power@1" ? [entry("power", on ? 1000 : 0)] : [];
  };
}

function freshDb() {
  const db = openDatabase(":memory:");
  migrate(db, VOLTGATE_MIGRATIONS);
  return db;
}

/** `db` und `clock` für einen Neustart auf derselben Datenbank */
function setup(
  db = freshDb(),
  clock = new FakeClock(),
  level: CoreLogLevel = "info",
  timezone = "Europe/Berlin",
) {
  const settings = new SettingsRepo(db);
  const datapoints = new Datapoints(clock);
  const command = vi.fn(() => Promise.resolve({ confirmed: true, ms: 10 }));
  const site: Site = { nodes: NODES };
  const devices = {
    datapoints,
    command,
    list: () => [{ id: "zaehler", name: "Zähler" }],
    onExternalChange: () => () => undefined,
    isMismatched: () => false,
  };
  const lines: string[] = [];
  const logger = createLogger({
    level,
    now: () => clock.now(),
    sink: { out: (l) => void lines.push(l), err: (l) => void lines.push(l) },
  });
  const events = new EventHub(logger);
  const service = new ControlService({
    settings,
    site: { get: () => site } as never,
    devices: devices as never,
    events,
    clock,
    logger,
    timezone: () => timezone,
  });
  service.saveConsumerSettings("trockner", { nominalPower: 1000, onDelay: 0 });
  service.saveConsumerSettings("pumpe", { nominalPower: 1000, onDelay: 0 });
  /**
   * Startphase: 2 Zyklen mit gutem Netzwert, in denen nichts geschaltet wird; danach ist auch die
   * Sperrzeit seit dem Start (60 s, Verbraucher ohne gespeicherte Zeiten) vorbei
   */
  const warmUp = async () => {
    for (let i = 0; i < 2; i++) await cycle(30_000);
  };
  const cycle = async (ms = 10_000) => {
    await service.runCycle();
    clock.advance(ms);
  };
  /** Handschaltung am Gerät (sonst aus commands.ts) */
  const manual = (device: string, to: boolean) => {
    datapoints.switches.set(device, to);
    const change: ExternalChange = {
      ...{ device, capability: "switch@1", key: "on" },
      ...{ from: !to, to, ts: clock.now() },
    };
    service["manual"].onChange(change);
  };
  const logged = (msg: string) => lines.filter((l) => l.includes(`msg=${msg}`));
  return {
    clock,
    service,
    datapoints,
    command,
    events,
    warmUp,
    cycle,
    manual,
    db,
    settings,
    logged,
    logger,
    site,
  };
}

describe("ControlService", () => {
  it("liest im Zyklus nur aus dem Prozessabbild", async () => {
    const { service, datapoints, warmUp } = setup();
    await warmUp();
    let reads = 0;
    // Der erste Lesezugriff liefert Überschuss, jeder weitere Bezug
    datapoints.grid = () => (reads++ === 0 ? -1200 : 5000);
    await service.runCycle();
    const [entry] = service.decisions({});
    expect(entry?.inputs.grid).toBe(-1200);
    expect(entry?.decisions.find((d) => d.consumer === "trockner")).toMatchObject({ action: "on" });
    expect(reads).toBe(1);
  });

  it("sendet im dry-run keine Befehle und führt den Zustand virtuell", async () => {
    const { service, command, warmUp } = setup();
    expect(service.settings().dryRun).toBe(true);
    await warmUp();
    await service.runCycle();
    expect(command).not.toHaveBeenCalled();
    expect(service.consumers().consumers[0]).toMatchObject({ id: "trockner", on: true });
    // 1900 W Überschuss reichen nur für Priorität 1
    expect(service.consumers().consumers[1]).toMatchObject({ id: "pumpe", on: false });
  });

  it("loggt den Zyklus nur bei debug, alle Zeilen mit derselben Nummer", async () => {
    const quiet = setup();
    await quiet.warmUp();
    await quiet.cycle();
    expect(quiet.logged("cycle")).toEqual([]);
    const { warmUp, cycle, logged } = setup(undefined, undefined, "debug");
    await warmUp();
    await cycle();
    const last = logged("cycle").at(-1) ?? "";
    expect(last).toMatch(
      /level=debug msg=cycle cycle=3 grid=-2000 consumption=-2000 .*dryRun=true$/,
    );
    expect(logged("decision").filter((l) => l.includes("cycle=3"))).toEqual([
      expect.stringMatching(/consumer=trockner action=on changed=true reason=core.reason.surplus/),
      expect.stringMatching(/consumer=pumpe action=off changed=false reason=/),
    ]);
    // Startphase: noch kein verfügbarer Überschuss, das Feld fehlt
    expect(logged("cycle")[0]).toMatch(
      /cycle=1 grid=-2000 consumption=-2000 gridReserve=100 dryRun=true full=true$/,
    );
  });

  it("nach dem Umschalten auf debug steht der volle Stand im Log, danach nur der Wechsel", async () => {
    const { warmUp, cycle, logged, logger } = setup();
    await warmUp();
    await cycle();
    logger.setLevel("debug");
    await cycle();
    await cycle();
    await cycle();
    expect(logged("cycle").map((line) => line.includes("full=true"))).toEqual([true, false, false]);
    expect(logged("decision").length).toBeLessThan(6);
  });

  it("meldet eine überschrittene Grenze einmal beim Beginn und beim Ende", async () => {
    const { service, warmUp, cycle, logged, site } = setup();
    const kreis = node("kreis", "circuit", { settings: { maxPower: 500 } });
    site.nodes = [...NODES.map((n) => (n.id === "pumpe" ? { ...n, parent: "kreis" } : n)), kreis];
    service.setMode("pumpe", "on");
    await warmUp();
    for (let i = 0; i < 3; i++) await cycle();
    expect(logged('"circuit limit exceeded"')).toEqual([
      expect.stringMatching(
        /consumer=pumpe node=kreis mode=on maxPower=500 w=\d+ a=[\d.]+ basis=devices$/,
      ),
    ]);
    site.nodes = NODES;
    await cycle();
    await cycle();
    expect(logged('"circuit limit ok"')).toEqual([
      expect.stringMatching(/level=info .*consumer=pumpe node=kreis mode=on$/),
    ]);
    expect(logged('"circuit limit exceeded"')).toHaveLength(1);
  });

  it("loggt im dry-run die Befehle gegen den gemeldeten Zustand, je Änderung einmal", async () => {
    const { service, command, warmUp, cycle, logged, datapoints } = setup();
    await warmUp();
    // Startphase: Verbraucher behalten ihren Zustand, kein Befehl würde gesendet
    expect(logged('"command skipped"')).toEqual([]);
    await cycle();
    await cycle();
    expect(command).not.toHaveBeenCalled();
    // Der Trockner ist simuliert an, gemeldet aber aus: eine Zeile, auch im zweiten Zyklus
    expect(logged('"command skipped"')).toEqual([
      expect.stringMatching(
        /consumer=trockner device=steckdose capability=switch@1 name=set on=true source=control dryRun=true$/,
      ),
    ]);
    // Das andere System schaltet ihn ein (Netz entsprechend): keine weitere Zeile
    datapoints.switches.set("steckdose", true);
    datapoints.grid = () => -1000;
    await cycle();
    expect(logged('"command skipped"')).toHaveLength(1);
    service.saveSettings({ dryRun: false });
    await cycle();
    expect(logged('"command skipped"')).toHaveLength(1);
  });

  it("schaltet ohne dry-run über die Befehle der Geräte", async () => {
    const { service, command, datapoints, clock, warmUp } = setup();
    service.saveSettings({ dryRun: false });
    datapoints.grid = () => -1500;
    await warmUp();
    await service.runCycle();
    expect(command).toHaveBeenCalledTimes(1);
    expect(command).toHaveBeenCalledWith(
      "steckdose",
      { capability: "switch@1", name: "set", args: { on: true } },
      CONTROL,
    );
    datapoints.switches.set("steckdose", true);
    datapoints.grid = () => -500;
    clock.advance(10_000);
    await service.runCycle();
    expect(command).toHaveBeenCalledTimes(1);
    expect(service.consumers().consumers[0]).toMatchObject({ on: true, power: 1000 });
  });

  it("Modus und Priorität wirken im nächsten Zyklus", async () => {
    const { service, command, warmUp } = setup();
    service.saveSettings({ dryRun: false });
    await warmUp();
    service.setOrder(["pumpe", "trockner"]);
    service.setMode("trockner", "off");
    await service.runCycle();
    expect(command).toHaveBeenCalledWith(
      "pumpe",
      expect.objectContaining({ args: { on: true } }),
      CONTROL,
    );
    expect(service.consumers().consumers.map((c) => [c.id, c.priority, c.reason?.key])).toEqual([
      ["pumpe", 1, "core.reason.surplus"],
      ["trockner", 2, "core.reason.modeOff"],
    ]);
    expect(() => service.setOrder(["gibtsnicht"])).toThrow(/not found/);
  });

  it("fasst gleiche Zyklen im Log zusammen und meldet sie über WS", async () => {
    const { service, events, warmUp, cycle } = setup();
    const summaries: unknown[] = [];
    events.subscribe("control", (payload) => summaries.push(payload));
    await warmUp();
    for (let i = 0; i < 4; i++) await cycle();
    // Startphase und der Zyklus mit der Einschaltung bleiben, die gleichen Folgezyklen zählen dazu
    const entries = service.decisions({});
    expect(entries).toHaveLength(2);
    expect(entries[1]).toMatchObject({ repeats: 1, cycle: 1 });
    expect(entries[1]?.decisions[0]?.reason.key).toBe("core.reason.startup");
    expect(entries[0]).toMatchObject({ repeats: 3, cycle: 3 });
    expect(entries[0]?.decisions[0]).toMatchObject({ consumer: "trockner", changed: true });
    expect(service.decisions({ consumer: "pumpe" })[0]?.decisions).toHaveLength(1);
    expect(summaries).toHaveLength(7); // Snapshot + 6 Zyklen
    expect(service.health().cycle.count).toBe(0); // runCycle direkt, nicht über den Takt
  });

  it("meldet die Auslastung der Grenzen über WS, nicht in der Startphase und ohne Netzwert", async () => {
    const { service, events, datapoints, cycle } = setup();
    const limited = NODES.map((n) =>
      n.type === "grid" ? { ...n, settings: { maxCurrent: 35 } } : n,
    );
    (service as unknown as { opts: { site: { get: () => Site } } }).opts.site.get = () => ({
      nodes: limited,
    });
    const summaries: { limits: unknown[] }[] = [];
    events.subscribe("control", (payload) => summaries.push(payload as { limits: unknown[] }));
    await cycle(); // Startphase
    expect(summaries.at(-1)?.limits).toEqual([]);
    await cycle();
    datapoints.grid = () => 4600;
    await cycle();
    expect(summaries.at(-1)?.limits).toEqual([
      {
        ...{ node: "netz", maxCurrent: 35, maxPower: null, w: 4600, a: 20 },
        ...{ currents: null, estimated: false, limiting: false },
      },
    ]);
    datapoints.quality.set("zaehler", "stale");
    datapoints.ts.set("zaehler", 0);
    await cycle(120_000);
    await cycle();
    expect(summaries.at(-1)?.limits).toEqual([]);
  });

  it("wartet ohne Netzwert", async () => {
    const { service } = setup();
    service.saveSettings({ dryRun: false });
    const noGrid = { nodes: NODES.slice(1) };
    // Netzknoten ohne Gerät: keine Verteilung
    (service as unknown as { opts: { site: { get: () => Site } } }).opts.site.get = () => noGrid;
    await service.runCycle();
    expect(service.consumers().consumers[0]?.reason?.key).toBe("core.reason.noGrid");
  });

  it("prüft Settings und Takt", () => {
    const { service } = setup();
    expect(() => service.saveSettings({ cycleInterval: 1 })).toThrow(/Invalid settings/);
    expect(service.saveSettings({ cycleInterval: 5, reserve: 0 })).toMatchObject({
      cycleInterval: 5,
      reserve: 0,
      dryRun: true,
    });
    expect(() => service.saveConsumerSettings("trockner", { sunShare: 0 })).toThrow(/sunShare/);
    expect(() => service.setMode("gibtsnicht", "on")).toThrow(/not found/);
  });

  it("schaltet in den ersten 2 Zyklen nach dem Start nicht", async () => {
    const { service, command, cycle } = setup();
    service.saveSettings({ dryRun: false });
    await cycle(30_000);
    await cycle(30_000);
    expect(command).not.toHaveBeenCalled();
    expect(service.consumers().consumers[0]?.reason?.key).toBe("core.reason.startup");
    await cycle();
    expect(command).toHaveBeenCalledTimes(1);
  });

  it("nach dem Schattenbetrieb beginnt die Startphase neu, sonst nicht", async () => {
    const { service, command, cycle, warmUp, logged } = setup();
    await warmUp();
    await cycle();
    service.saveSettings({ dryRun: false });
    expect(logged('"startup phase restarted"')).toHaveLength(1);
    await cycle();
    expect(service.consumers().consumers[0]?.reason?.key).toBe("core.reason.startup");
    await cycle();
    expect(command).not.toHaveBeenCalled();
    await cycle();
    expect(command).toHaveBeenCalledTimes(1);
  });

  it("Schattenbetrieb an und wieder an: keine neue Startphase", async () => {
    const { service, cycle, warmUp, logged } = setup();
    await warmUp();
    await cycle();
    service.saveSettings({ dryRun: true, reserve: 50 });
    await cycle();
    expect(service.consumers().consumers[0]?.reason?.key).not.toBe("core.reason.startup");
    expect(logged('"startup phase restarted"')).toEqual([]);
  });
});

describe("ControlService: Sicherheit", () => {
  it("fehlt der Netzwert in der Startphase länger als holdAfterStale, gilt der sichere Zustand", async () => {
    const { service, command, datapoints, clock, cycle } = setup();
    service.saveSettings({ dryRun: false });
    datapoints.switches.set("steckdose", true);
    await cycle(1000);
    datapoints.quality.set("zaehler", "stale");
    datapoints.ts.set("zaehler", clock.now() - 1000);
    await cycle(30_000);
    expect(command).not.toHaveBeenCalled();
    await cycle(40_000);
    await cycle();
    expect(command).toHaveBeenCalledWith(
      "steckdose",
      expect.objectContaining({ args: { on: false } }),
      CONTROL,
    );
  });

  /** Trockner (smart) und Pumpe (Modus on) laufen; danach fällt der Netzzähler aus */
  async function running() {
    const ctx = setup();
    const { service, datapoints, warmUp, cycle } = ctx;
    service.saveSettings({ dryRun: false });
    service.setMode("pumpe", "on");
    datapoints.switches.set("pumpe", true);
    await warmUp();
    await cycle();
    datapoints.switches.set("steckdose", true);
    ctx.command.mockClear();
    datapoints.quality.set("zaehler", "stale");
    datapoints.ts.set("zaehler", ctx.clock.now() - 10_000);
    return ctx;
  }

  it("hält bis 60 s nach dem letzten guten Netzwert, danach sicherer Zustand; Modus on bleibt", async () => {
    const { service, command, clock, cycle } = await running();
    clock.advance(49_000); // letzter guter Wert vor 59 s
    await cycle(0);
    expect(command).not.toHaveBeenCalled();
    const held = service.consumers().consumers[0]?.reason;
    expect(held).toEqual({ key: "core.reason.gridStale", params: { device: "Zähler", age: 59 } });
    expect(service.pause()?.key).toBe("core.reason.gridStale");
    clock.advance(2000); // vor 61 s
    await cycle();
    expect(command).toHaveBeenCalledTimes(1);
    expect(command).toHaveBeenCalledWith(
      "steckdose",
      expect.objectContaining({ args: { on: false } }),
      CONTROL,
    );
    expect(service.consumers().consumers[1]?.reason?.key).toBe("core.reason.modeOn");
  });

  it("safeState on und hold wirken", async () => {
    const { service, command, clock, cycle } = await running();
    service.saveConsumerSettings("trockner", { nominalPower: 1000, safeState: "hold" });
    service.setMode("pumpe", "smart");
    service.saveConsumerSettings("pumpe", { nominalPower: 1000, safeState: "on" });
    clock.advance(70_000);
    await cycle();
    expect(command).not.toHaveBeenCalled();
    expect(service.consumers().consumers.map((c) => c.reason?.key)).toEqual([
      "core.reason.safeState",
      "core.reason.safeState",
    ]);
  });

  it("sendet einem nicht erreichbaren Verbraucher keine Befehle", async () => {
    const { service, command, datapoints, warmUp } = setup();
    service.saveSettings({ dryRun: false });
    datapoints.quality.set("steckdose", "stale");
    await warmUp();
    await service.runCycle();
    expect(command).not.toHaveBeenCalledWith("steckdose", expect.anything());
    expect(service.consumers().consumers[0]).toMatchObject({
      reachable: false,
      reason: { key: "core.reason.unreachable" },
    });
  });
});

describe("ControlService: Handschaltung", () => {
  async function ready(settings: Record<string, unknown> = {}) {
    const ctx = setup();
    ctx.service.saveSettings({ dryRun: false });
    ctx.service.saveConsumerSettings("trockner", { nominalPower: 1000, ...settings });
    ctx.datapoints.grid = () => 0; // kein Überschuss: Smart bliebe aus
    await ctx.warmUp();
    return ctx;
  }

  it("expire: Modus bis expireAt, endet beim Gegenzustand", async () => {
    const { service, command, clock, cycle, manual } = await ready({ expireAt: "06:00" });
    manual("steckdose", true);
    const status = service.consumers().consumers[0];
    expect(status?.mode).toBe("smart");
    expect(status?.manual).toMatchObject({ mode: "on" });
    expect(status?.manual?.until).toBeGreaterThan(clock.now());
    await cycle();
    expect(service.consumers().consumers[0]?.reason?.key).toBe("core.reason.manual");
    expect(command).not.toHaveBeenCalled();
    manual("steckdose", false);
    expect(service.consumers().consumers[0]?.manual).toBeNull();
    manual("steckdose", true);
    clock.advance((service.consumers().consumers[0]?.manual?.until ?? 0) - clock.now());
    await cycle();
    expect(service.consumers().consumers[0]?.manual).toBeNull();
    expect(
      service.decisions({ consumer: "trockner" }).map((e) => e.decisions[0]?.reason.key),
    ).toContain("core.reason.manualExpire");
  });

  it("nennt die Uhrzeit des Hauses, unabhängig von der Zeitzone des Prozesses", async () => {
    const { service, manual, clock } = setup(undefined, undefined, "info", "America/New_York");
    service.saveSettings({ dryRun: false });
    service.saveConsumerSettings("trockner", { nominalPower: 1000, expireAt: "06:00" });
    manual("steckdose", true);
    expect(service.decisions({})[0]?.decisions[0]?.reason).toEqual({
      key: "core.reason.manualExpire",
      params: { time: "06:00" },
    });
    expect(clock.now()).toBe(Date.parse("2026-01-01T00:00:00Z"));
    expect(service.consumers().consumers[0]?.manual?.until).toBe(
      Date.parse("2026-01-01T11:00:00Z"),
    );
  });

  it("keep bleibt, ignore wird nach 2 s zurückgeschaltet", async () => {
    const keep = await ready({ onManual: "keep" });
    keep.manual("steckdose", true);
    keep.clock.advance(48 * 3_600_000);
    await keep.cycle();
    expect(keep.service.consumers().consumers[0]?.manual).toMatchObject({ until: null });
    expect(keep.command).not.toHaveBeenCalled();

    const ignore = await ready({ onManual: "ignore" });
    ignore.manual("steckdose", true);
    await ignore.cycle(3000); // innerhalb von 2 s: gesperrt
    expect(ignore.command).not.toHaveBeenCalled();
    await ignore.cycle();
    expect(ignore.command).toHaveBeenCalledWith(
      "steckdose",
      expect.objectContaining({ args: { on: false } }),
      CONTROL,
    );
  });

  it("protokolliert im dry-run nur", async () => {
    const { service, command, manual } = await ready();
    service.saveSettings({ dryRun: true });
    manual("steckdose", true);
    expect(service.consumers().consumers[0]?.manual).toBeNull();
    expect(service.decisions({})[0]?.decisions[0]?.reason.key).toBe("core.reason.manualDryRun");
    expect(command).not.toHaveBeenCalled();
  });
});

describe("ControlService: Schutzzeiten über einen Neustart", () => {
  const offCommand = expect.objectContaining({ args: { on: false } });
  const onCommand = expect.objectContaining({ args: { on: true } });

  const params = { nominalPower: 1000, onDelay: 0, offDelay: 0, minOffTime: 600 };

  /** Trockner läuft beim Start und wird nach der Mindestlaufzeit (60 s) mangels Überschuss aus */
  async function switchedOff() {
    const first = setup();
    first.service.saveSettings({ dryRun: false });
    first.service.saveConsumerSettings("trockner", params);
    first.datapoints.switches.set("steckdose", true);
    first.datapoints.grid = () => 500;
    await first.warmUp();
    await first.cycle();
    expect(first.command).toHaveBeenCalledWith("steckdose", offCommand, CONTROL);
    first.datapoints.switches.set("steckdose", false);
    await first.cycle();
    first.service.stop();
    return { first, offAt: first.clock.now() - 10_000 };
  }

  it("hält die Sperrzeit nach einem Neustart ein", async () => {
    const { first, offAt } = await switchedOff();
    expect(first.service.store.consumerTimes().get("trockner")).toMatchObject({
      on: false,
      lastOff: offAt,
    });
    const second = setup(first.db, new FakeClock(first.clock.now() + 5000));
    second.service.saveConsumerSettings("trockner", params); // setup setzt die Parameter zurück
    second.datapoints.grid = () => -2000;
    await second.warmUp();
    while (second.clock.now() < offAt + 600_000) {
      await second.cycle();
      expect(second.command).not.toHaveBeenCalledWith("steckdose", onCommand, CONTROL);
    }
    await second.cycle();
    expect(second.command).toHaveBeenCalledWith("steckdose", onCommand, CONTROL);
  });

  it("ohne gespeicherten Eintrag gilt die Startzeit", async () => {
    const { service, command, datapoints, cycle, clock } = setup();
    const start = clock.now();
    service.saveSettings({ dryRun: false });
    datapoints.grid = () => -2000;
    await cycle(25_000);
    await cycle(25_000);
    await cycle(); // 50 s nach dem Start: Sperrzeit seit dem Start
    expect(command).not.toHaveBeenCalled();
    expect(service.consumers().consumers[0]?.reason?.key).toBe("core.reason.minOffTime");
    expect(service.store.consumerTimes().get("trockner")).toMatchObject({ lastOff: start });
    await cycle(); // 60 s
    expect(command).toHaveBeenCalledWith("steckdose", onCommand, CONTROL);
  });

  it("ein Zyklus ohne Wechsel schreibt control.consumerTimes nicht", async () => {
    const { settings, datapoints, warmUp, cycle } = setup();
    datapoints.grid = () => 0; // kein Überschuss: nichts schaltet
    await warmUp();
    const set = vi.spyOn(settings, "set");
    await cycle();
    await cycle();
    expect(set.mock.calls.filter(([key]) => key === "control.consumerTimes")).toEqual([]);
  });
});

describe("ControlService: Halten am Speicher", () => {
  const NORMAL = { capability: "battery.control@1", name: "setMode", args: { mode: "normal" } };

  /** Speicher `speicher` (Gerät `akku`) mit „Halten, solange läuft“ für den Trockner, ohne Strategie */
  function withStorage() {
    const t = setup();
    const storage = node("speicher", "storage", {
      ...{ device: "akku", capability: "battery@1" },
      settings: { holdWhile: ["trockner"] },
    });
    t.site.nodes = [...NODES, storage];
    const base = t.datapoints.entries;
    const akku = (capability?: string): DatapointEntry[] => {
      const entry = (key: string, value: unknown) => ({
        ...{ device: "akku", capability: capability ?? "", key, value },
        ...{ ts: t.clock.now(), quality: "good" as const },
      });
      if (capability === "battery.control@1") return [entry("mode", "hold")];
      return capability === "battery@1" ? [entry("soc", 60), entry("power", 0)] : [];
    };
    t.datapoints.entries = (query) =>
      query.device === "akku" ? akku(query.capability) : base(query);
    t.service.saveSettings({ dryRun: false });
    return t;
  }

  const normalized = (command: ReturnType<typeof setup>["command"]) =>
    command.mock.calls.filter((call) => (call as unknown[])[0] === "akku");

  it("normalisiert einen nicht geführten Speicher nicht, solange er hält, danach schon", async () => {
    const { service, datapoints, command, cycle, warmUp, logged } = withStorage();
    datapoints.grid = () => 500;
    datapoints.switches.set("steckdose", true);
    await warmUp();
    await cycle();
    expect(service.batteryDecision("speicher")).toEqual({
      mode: "hold",
      reason: { key: "core.reason.batteryHoldWhile", params: { consumer: "trockner" } },
    });
    datapoints.switches.set("steckdose", false);
    for (let i = 0; i < 5; i++) await cycle();
    expect(service.batteryDecision("speicher")?.reason.key).toBe("core.reason.batteryHoldAfter");
    expect(normalized(command)).toEqual([]);
    await cycle();
    await cycle();
    expect(service.batteryDecision("speicher")).toBeNull();
    expect(normalized(command)).toEqual([["akku", NORMAL, CONTROL]]);
    expect(logged(`"battery set to normal"`)[0]).toContain("cause=untargeted");
  });
});

describe("ControlService: gelernte Leistung", () => {
  it("eine neue Nennleistung setzt sie zurück, eine geleerte oder gleiche nicht", async () => {
    const { service, datapoints, cycle } = setup();
    const learned = () => service.consumers().consumers[0]?.learnedPower;
    datapoints.switches.set("steckdose", true);
    await cycle();
    expect(learned()).toBe(1000);
    service.saveConsumerSettings("trockner", { nominalPower: 1000, sunShare: 50 });
    service.saveConsumerSettings("trockner", { sunShare: 50 });
    expect(learned()).toBe(1000);
    service.saveConsumerSettings("trockner", { nominalPower: 1200 });
    expect(learned()).toBeNull();
  });
});

describe("ControlService: Einschaltschwelle im Status", () => {
  const thresholdOf = (service: ControlService, id: string) =>
    service.consumers().consumers.find((each) => each.id === id)?.threshold;

  it("Nennleistung × Sonnenanteil; gleich `threshold(id)`", () => {
    const { service } = setup();
    service.saveConsumerSettings("trockner", { nominalPower: 1800, sunShare: 80 });
    const expected = { watts: 1440, need: 1800, sunShare: 80, basis: "nominal" };
    expect(thresholdOf(service, "trockner")).toEqual(expected);
    expect(service.threshold("trockner")).toEqual(expected);
  });

  it("ohne Nennleistung unbekannt, danach mit der gelernten Leistung", async () => {
    const { service, datapoints, cycle } = setup();
    service.saveConsumerSettings("trockner", { sunShare: 50 });
    expect(thresholdOf(service, "trockner")).toEqual({
      ...{ watts: null, need: null, sunShare: 50, basis: null },
    });
    datapoints.switches.set("steckdose", true);
    await cycle();
    expect(thresholdOf(service, "trockner")).toEqual({
      ...{ watts: 500, need: 1000, sunShare: 50, basis: "learned" },
    });
  });

  it("Wallbox: Mindestleistung ein- und dreiphasig", () => {
    const { service, datapoints, site } = setup();
    site.nodes = [
      ...NODES,
      node("auto", "consumer", { device: "wallbox", capability: "charger@1" }),
    ];
    datapoints.values.set("wallbox charger@1", { enabled: false, minCurrent: 6, maxCurrent: 16 });
    // Ohne `charger.phases@1` rechnet die Regelung dreiphasig: 6 A × 230 V × 3
    expect(thresholdOf(service, "auto")).toMatchObject({ watts: 4140, basis: "charger" });
    datapoints.values.set("wallbox charger.phases@1", { phases: 1 });
    expect(thresholdOf(service, "auto")).toMatchObject({ watts: 1380, basis: "charger" });
    expect(service.threshold("auto")).toEqual(thresholdOf(service, "auto"));
  });

  it("ohne „Schalten erlauben“ null", () => {
    const { service, site } = setup();
    site.nodes = [
      ...NODES,
      node("tv", "consumer", { device: "pumpe", capability: "meter.power@1" }),
    ];
    expect(thresholdOf(service, "tv")).toBeNull();
    expect(service.threshold("tv")).toBeNull();
  });

  it("nach dem Speichern der Regelparameter enthält das Ereignis den neuen Wert", () => {
    const { service, events } = setup();
    const publish = vi.spyOn(events, "publish");
    service.saveConsumerSettings("trockner", { nominalPower: 2000 });
    const lists = publish.mock.calls.filter(([topic]) => topic === "consumers");
    const { consumers } = lists.at(-1)?.[1] as ConsumerList;
    expect(consumers.find((each) => each.id === "trockner")?.threshold?.watts).toBe(2000);
  });
});
