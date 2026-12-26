// Nachgebaute Anlage für Tests über mehrere Zyklen: echter `ControlService`, Geräte im Speicher.
// Befehle wirken erst nach dem Zyklus und werden je Gerät mit Zeitpunkt gezählt.
import type { CommandBody, DatapointEntry, Quality, SiteNode } from "@voltgate/sdk/schema";
import { FakeClock } from "@voltgate/sdk/testing";
import { ControlService, type DirectiveSource } from "../../src/control/service.js";
import { openDatabase } from "../../src/db/database.js";
import { migrate } from "../../src/db/migrate.js";
import { VOLTGATE_MIGRATIONS } from "../../src/db/migrations/voltgate/index.js";
import { SettingsRepo } from "../../src/db/settings-repo.js";
import { createLogger } from "../../src/logger.js";
import { EventHub } from "../../src/server/events.js";

/** Werte eines Geräts nach `<capability>/<key>` */
type Values = Record<string, unknown>;

export interface FakeDevice {
  values: () => Values;
  command?: (body: CommandBody) => void;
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
}

export class Plant {
  readonly clock: FakeClock;
  readonly db: ReturnType<typeof freshDb>;
  readonly service: ControlService;
  readonly sent: SentCommand[] = [];
  readonly lines: string[] = [];
  private waiting: SentCommand[] = [];

  constructor(private readonly opts: PlantOptions) {
    this.clock = opts.clock ?? new FakeClock();
    this.db = opts.db ?? freshDb();
    const add = (line: string) => void this.lines.push(line);
    this.service = new ControlService({
      settings: new SettingsRepo(this.db),
      site: { get: () => ({ nodes: opts.nodes }) } as never,
      devices: this.devices() as never,
      events: new EventHub(),
      clock: this.clock,
      logger: createLogger({
        level: "info",
        now: () => this.clock.now(),
        sink: { out: add, err: add },
      }),
      strategies: opts.strategies,
    });
    this.service.saveSettings({ dryRun: false, reserve: 0 });
  }

  /** Startphase und Sperrzeit seit dem Start vorbei (ohne Entscheidungen) */
  async warmUp(): Promise<void> {
    for (let i = 0; i < 2; i++) await this.run(1, 30_000);
  }

  /** `n` Zyklen; Befehle wirken jeweils nach dem Zyklus */
  async run(n: number, ms = 10_000): Promise<void> {
    for (let i = 0; i < n; i++) {
      await this.service.runCycle();
      await this.service["writer"].idle();
      for (const { device, body } of this.waiting) this.opts.devices[device]?.command?.(body);
      this.waiting = [];
      this.clock.advance(ms);
    }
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
      datapoints: { entries: this.entries, values: () => ({}) },
      command: (device: string, body: CommandBody) => {
        const command = { at: this.clock.now(), device, body };
        this.sent.push(command);
        this.waiting.push(command);
        return Promise.resolve({ confirmed: true, ms: 1 });
      },
      list: () => [],
      onExternalChange: () => () => undefined,
      isMismatched: () => false,
    };
  }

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

/** Wallbox mit angestecktem Auto, das mit dem eingestellten Strom lädt; Phasen auf Wunsch umschaltbar */
export class Charger implements FakeDevice {
  enabled = false;
  current = 6;
  phases = 3;
  meterLost?: FakeDevice["meterLost"];
  constructor(private readonly opts: { metered?: boolean; switchable?: boolean } = {}) {}
  get power(): number {
    return this.enabled ? this.current * 230 * this.phases : 0;
  }
  values = (): Values => ({
    "charger@1/enabled": this.enabled,
    "charger@1/current": this.current,
    "charger@1/status": this.enabled ? "charging" : "connected",
    ...(this.opts.switchable && { "charger.phases@1/phases": this.phases }),
    ...(this.opts.metered !== false && { "meter.power@1/power": this.power }),
  });
  command = (body: CommandBody) => {
    if (body.name === "enable") this.enabled = body.args.enabled === true;
    if (body.name === "setCurrent") this.current = Number(body.args.current);
    if (body.name === "setPhases") this.phases = Number(body.args.phases);
  };
}
