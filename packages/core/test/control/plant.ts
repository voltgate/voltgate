// Nachgebaute Anlage für Tests über mehrere Zyklen: echter `ControlService`, Geräte im Speicher.
// Befehle wirken erst nach dem Zyklus und werden je Gerät mit Zeitpunkt gezählt. Zwischen zwei Zyklen
// läuft die Uhr bei offenen Abläufen in Schritten von 1 s, damit Wartezeiten (Phasenwechsel) vergehen.
import type { CommandBody, DatapointEntry, Quality, SiteNode } from "@voltgate/sdk/schema";
import { FakeClock, flushPromises } from "@voltgate/sdk/testing";
import { ControlService, type DirectiveSource } from "../../src/control/service.js";
import { openDatabase } from "../../src/db/database.js";
import { migrate } from "../../src/db/migrate.js";
import { VOLTGATE_MIGRATIONS } from "../../src/db/migrations/voltgate/index.js";
import { SettingsRepo } from "../../src/db/settings-repo.js";
import { createLogger, type CoreLogLevel } from "../../src/logger.js";
import { EventHub } from "../../src/server/events.js";

const STEP_MS = 1000;

/** Werte eines Geräts nach `<capability>/<key>` */
type Values = Record<string, unknown>;

export interface FakeDevice {
  values: () => Values;
  command?: (body: CommandBody) => void;
  /** Befehl kommt am Gerät nicht an; er zählt trotzdem als gesendet */
  failing?: boolean;
  /** Eingefrorener Zeitstempel und Qualität eines ausgefallenen Messwerts (`meter.power@1`) */
  meterLost?: { quality: Quality; ts: number; value: number };
}

export interface SentCommand {
  at: number;
  device: string;
  body: CommandBody;
}

export const node = (
  id: string,
  type: SiteNode["type"],
  parent: string | null,
  extra: Partial<SiteNode> = {},
): SiteNode => ({ id, type, name: id, parent, settings: {}, ...extra });

export function freshDb() {
  const db = openDatabase(":memory:");
  migrate(db, VOLTGATE_MIGRATIONS);
  return db;
}

/** Schaltgerät mit fester Leistung, auf Wunsch mit eigenem Zähler und Standby */
export class Appliance implements FakeDevice {
  on = false;
  meterLost?: FakeDevice["meterLost"];
  constructor(
    public watts: number,
    private readonly opts: { metered?: boolean; standby?: number } = {},
  ) {}
  get power(): number {
    return this.on ? this.watts : (this.opts.standby ?? 0);
  }
  values = (): Values => ({
    "switch@1/on": this.on,
    ...(this.opts.metered && { "meter.power@1/power": this.power }),
  });
  command = (body: CommandBody) => void (this.on = body.args.on === true);
}

export interface PlantOptions {
  nodes: SiteNode[];
  devices: Record<string, FakeDevice>;
  db?: ReturnType<typeof freshDb>;
  clock?: FakeClock;
  strategies?: DirectiveSource;
  /** Log-Level (Standard `info`) */
  level?: CoreLogLevel;
}

export class Plant {
  readonly clock: FakeClock;
  readonly db: ReturnType<typeof freshDb>;
  readonly events: EventHub;
  readonly service: ControlService;
  readonly sent: SentCommand[] = [];
  readonly lines: string[] = [];
  private waiting: SentCommand[] = [];

  constructor(private readonly opts: PlantOptions) {
    this.clock = opts.clock ?? new FakeClock();
    this.db = opts.db ?? freshDb();
    const add = (line: string) => void this.lines.push(line);
    const logger = createLogger({
      level: opts.level ?? "info",
      now: () => this.clock.now(),
      sink: { out: add, err: add },
    });
    this.events = new EventHub(logger);
    this.service = new ControlService({
      settings: new SettingsRepo(this.db),
      site: { get: () => ({ nodes: opts.nodes }) } as never,
      devices: this.devices() as never,
      events: this.events,
      clock: this.clock,
      logger,
      strategies: opts.strategies,
      timezone: () => "Europe/Berlin",
    });
    this.service.saveSettings({ dryRun: false, reserve: 0 });
  }

  /** Startphase und Sperrzeit seit dem Start vorbei (ohne Entscheidungen) */
  async warmUp(): Promise<void> {
    for (let i = 0; i < 2; i++) await this.run(1, 30_000);
  }

  /** `n` Zyklen im Abstand `ms`; Befehle wirken nach dem Zyklus bzw. nach jedem Schritt der Uhr */
  async run(n: number, ms = 10_000): Promise<void> {
    for (let i = 0; i < n; i++) {
      await this.service.runCycle();
      await this.applyCommands();
      await this.advance(ms);
    }
  }

  /** Ohne offenen Ablauf passiert zwischen zwei Zyklen nichts, dann reicht ein Schritt */
  private async advance(ms: number): Promise<void> {
    for (let left = ms; left > 0;) {
      const flowing = this.service["writer"]["running"].size > 0;
      const step = flowing ? Math.min(STEP_MS, left) : left;
      await this.clock.advanceAsync(step);
      await this.applyCommands();
      left -= step;
    }
  }

  private async applyCommands(): Promise<void> {
    await flushPromises();
    for (const { device, body } of this.waiting) this.opts.devices[device]?.command?.(body);
    this.waiting = [];
  }

  /** Gesendete Schaltbefehle eines Geräts als `[Sekunden seit from, on]` */
  switches(device: string, from = 0): [number, boolean][] {
    return this.sent
      .filter((each) => each.device === device && each.body.name === "set")
      .map((each) => [(each.at - from) / 1000, each.body.args.on === true]);
  }

  reasonOf(consumer: string): string | undefined {
    const [entry] = this.service.decisions({ consumer });
    return entry?.decisions[0]?.reason.key.replace("core.reason.", "");
  }

  private devices() {
    return {
      datapoints: { entries: this.entries },
      command: (device: string, body: CommandBody) => {
        const command = { at: this.clock.now(), device, body };
        this.sent.push(command);
        if (this.opts.devices[device]?.failing) return Promise.reject(new Error("offline"));
        this.waiting.push(command);
        return Promise.resolve({ confirmed: true, ms: 1 });
      },
      list: () => [],
      onExternalChange: () => () => undefined,
      isMismatched: () => false,
      providesMap: this.provides,
    };
  }

  /** Capabilities je Gerät aus seinen Werten */
  private readonly provides = () => {
    const capabilities = (fake: FakeDevice) =>
      new Set(Object.keys(fake.values()).map((key) => key.split("/")[0] ?? ""));
    const devices = Object.entries(this.opts.devices);
    return new Map(devices.map(([id, fake]) => [id, [...capabilities(fake)]]));
  };

  private readonly entries = (query: { device?: string; capability?: string }) => {
    const { device = "", capability = "" } = query;
    const fake = this.opts.devices[device];
    const lost = capability === "meter.power@1" ? fake?.meterLost : undefined;
    return Object.entries(fake?.values() ?? {})
      .filter(([key]) => key.startsWith(`${capability}/`))
      .map(([key, value]): DatapointEntry => {
        const base = { device, capability, key: key.slice(capability.length + 1) };
        if (lost) return { ...base, ...lost };
        return { ...base, value, ts: this.clock.now(), quality: "good" };
      });
  };
}

/**
 * Wallbox mit angestecktem Auto (ohne: `plugged = false`), das mit dem eingestellten Strom lädt, voll
 * (`full`) nur noch mit `residual` W; Phasen auf Wunsch umschaltbar
 */
export class Charger implements FakeDevice {
  enabled = false;
  current = 6;
  phases = 3;
  plugged = true;
  full = false;
  residual = 0;
  meterLost?: FakeDevice["meterLost"];
  constructor(private readonly opts: { metered?: boolean; switchable?: boolean } = {}) {}
  get power(): number {
    if (!this.enabled || !this.plugged) return 0;
    return this.full ? this.residual : this.current * 230 * this.phases;
  }
  private get status(): string {
    if (!this.plugged) return "idle";
    if (this.full) return "complete";
    return this.enabled ? "charging" : "connected";
  }
  values = (): Values => ({
    "charger@1/enabled": this.enabled,
    "charger@1/current": this.current,
    "charger@1/status": this.status,
    ...(this.opts.switchable && { "charger.phases@1/phases": this.phases }),
    ...(this.opts.metered !== false && { "meter.power@1/power": this.power }),
  });
  command = (body: CommandBody) => {
    if (body.name === "enable") this.enabled = body.args.enabled === true;
    if (body.name === "setCurrent") this.current = Number(body.args.current);
    if (body.name === "setPhases") this.phases = Number(body.args.phases);
  };
}
