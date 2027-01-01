// Regelung als Fassade: legt die Bausteine an, verbindet sie und bedient Core und API. Den Ablauf
// eines Zyklus hat `CycleRunner`, den Zustand der Verbraucher `ConsumerStates`, die Speicher
// `StorageControl`, Status und Bedienung der Verbraucher `ConsumerService`. Hier liegen Takt, Beenden,
// Einstellungen und Schattenbetrieb.
import type { Clock } from "@voltgate/sdk";
import { errorMessage, realFloor } from "@voltgate/sdk/internal";
import type {
  BatteryDecision,
  CommandBody,
  ConsumerDetail,
  ConsumerList,
  ConsumerMode,
  ConsumerStatus,
  ControlSettings,
  DecisionEntry,
  DecisionQuery,
  ImageConsumer,
  OutlookThreshold,
  Reason,
  SettingValues,
  ShadowStatus,
} from "@voltgate/sdk/schema";
import { within } from "../clock.js";
import type { SettingsRepo } from "../db/settings-repo.js";
import { COMMAND_TIMEOUT_MS } from "../devices/commands.js";
import type { DeviceManager } from "../devices/device-manager.js";
import type { CoreLogger } from "../logger.js";
import type { EventHub } from "../server/events.js";
import type { SiteService } from "../site/service.js";
import { ConsumerService, CONSUMERS_TOPIC } from "./consumer-service.js";
import { ConsumerStates } from "./consumer-states.js";
import { ControlStore } from "./control-store.js";
import { CycleTimer, type DirectiveSource } from "./cycle.js";
import { CONTROL_TOPIC, CycleRunner } from "./cycle-runner.js";
import { DecisionLog } from "./decision-log.js";
import { ManualSwitches } from "./manual-switches.js";
import { CommandPreview } from "./preview.js";
import { chargerCurrentOf, readerOf } from "./process-image.js";
import { shadowStatus, trackShadow } from "./shadow.js";
import { StorageControl } from "./storage-control.js";
import { CommandWriter } from "./write.js";

export type { DirectiveSource } from "./cycle.js";

export interface ControlServiceOptions {
  settings: SettingsRepo;
  site: SiteService;
  devices: DeviceManager;
  events: EventHub;
  clock: Clock;
  logger: CoreLogger;
  /** Zeitzone des Hauses (Ablauf der Handschaltung) */
  timezone: () => string;
  strategies?: DirectiveSource;
}

export class ControlService {
  readonly store: ControlStore;
  readonly log = new DecisionLog();
  private readonly writer: CommandWriter;
  private readonly preview: CommandPreview;
  private readonly timer: CycleTimer;
  private readonly manual: ManualSwitches;
  private readonly states: ConsumerStates;
  private readonly storages: StorageControl;
  private readonly runner: CycleRunner;
  private readonly consumerService: ConsumerService;
  private unsubscribe: (() => void) | null = null;

  constructor(private readonly opts: ControlServiceOptions) {
    this.store = new ControlStore(opts.settings);
    this.states = new ConsumerStates(this.store, opts.clock);
    this.writer = this.createWriter();
    this.preview = new CommandPreview(opts.logger, (id, action, now) =>
      this.writer.isHeld(id, action, now),
    );
    this.manual = this.createManual();
    const { store, log, states, manual, writer, preview } = this;
    this.storages = new StorageControl({ ...opts, writer, preview });
    this.runner = new CycleRunner({
      ...{ ...opts, store, log, states, manual, writer, preview, storages: this.storages },
      publishConsumers: () => this.consumerService.publish(),
    });
    const { runner } = this;
    this.consumerService = new ConsumerService({ ...opts, store, states, manual, writer, runner });
    this.timer = new CycleTimer(opts.clock, opts.logger, () => this.runCycle());
    opts.events.register(CONTROL_TOPIC, () => runner.summary());
    opts.events.register(CONSUMERS_TOPIC, () => this.consumers());
  }

  private createWriter(): CommandWriter {
    const { clock, devices, logger } = this.opts;
    const execute = (device: string, body: CommandBody) =>
      devices.command(device, body, { source: "control" });
    return new CommandWriter(execute, logger, {
      ...{ clock, entries: readerOf(devices) },
      onPhaseAbort: (consumer) => this.states.blockPhases(consumer),
    });
  }

  /** Greift erst beim Aufruf auf Zyklus und Verbraucher zu, die danach entstehen */
  private createManual(): ManualSwitches {
    const { clock, logger, timezone } = this.opts;
    return new ManualSwitches({
      ...{ store: this.store, writer: this.writer, log: this.log, clock, logger, timezone },
      consumers: () => this.consumerService.all(),
      last: () => this.runner.lastRun(),
      changed: () => this.consumerService.publish(),
      chargerCurrent: (device) => chargerCurrentOf(this.opts.devices, device),
    });
  }

  /** Takt starten und Handschaltungen der Geräte verfolgen */
  start(): void {
    trackShadow(this.store, this.opts.clock.now());
    this.timer.start(this.store.settings().cycleInterval * 1000);
    this.unsubscribe ??= this.opts.devices.onExternalChange((change) =>
      this.manual.onChange(change),
    );
  }

  stop(): void {
    this.timer.stop();
    this.unsubscribe?.();
    this.unsubscribe = null;
  }

  /**
   * Geordnetes Beenden: Takt aus, laufende Befehle abwarten, dann außerhalb des Schattenbetriebs
   * alle Speicher mit Modus ≠ `normal` auf `normal` (Wallboxen und Schalter bleiben, → ADR-015).
   * Fehler werden geloggt, nicht weitergeworfen.
   */
  async shutdown(): Promise<void> {
    this.stop();
    const { clock } = this.opts;
    const timeoutMs = realFloor(clock, COMMAND_TIMEOUT_MS);
    try {
      await within(clock, this.writer.idle(), timeoutMs);
      this.storages.finishGridCharges("shutdown");
      if (this.store.settings().dryRun) return;
      await this.storages.shutdown(this.opts.site.get().nodes, timeoutMs);
    } catch (err) {
      this.opts.logger.error("control shutdown failed", { error: errorMessage(err) });
    }
  }

  health() {
    return { cycle: this.timer.health(), dryRun: this.store.settings().dryRun };
  }

  settings(): ControlSettings {
    return this.store.settings();
  }

  /** Speichert; ein neuer Takt gilt sofort, das Ende des Schattenbetriebs beginnt mit der Startphase */
  saveSettings(input: unknown): ControlSettings {
    const before = this.store.settings();
    const saved = this.store.saveSettings(input);
    if (saved.dryRun && !before.dryRun) this.storages.requestNormalize();
    if (!saved.dryRun && before.dryRun) this.runner.restartStartup();
    trackShadow(this.store, this.opts.clock.now());
    this.opts.logger.info("control settings changed", { ...saved });
    if (saved.cycleInterval !== before.cycleInterval) this.start();
    this.consumerService.publish();
    return saved;
  }

  /** Schattenbetrieb: seit wann, Entscheidungen der letzten 24 h, Link zur Checkliste */
  shadow(): ShadowStatus {
    return shadowStatus(this.store, this.log, this.opts.clock.now());
  }

  decisions(query: DecisionQuery): DecisionEntry[] {
    return this.log.list(query);
  }

  // Ablauf (`CycleRunner`)

  /** Ein Zyklus (öffentlich für Tests) */
  async runCycle(): Promise<void> {
    await this.runner.run();
  }

  onCycle(listener: () => void): () => void {
    return this.runner.onCycle(listener);
  }

  pause(): Reason | null {
    return this.runner.pause();
  }

  batteryDecision(id: string): Pick<BatteryDecision, "mode" | "reason"> | null {
    return this.runner.batteryDecision(id);
  }

  // Verbraucher (`ConsumerService`)

  consumers(): ConsumerList {
    return this.consumerService.list();
  }

  consumer(id: string): ConsumerDetail {
    return this.consumerService.detail(id);
  }

  threshold(id: string): OutlookThreshold | null {
    return this.consumerService.threshold(id);
  }

  previewThreshold(id: string): OutlookThreshold | null {
    return this.consumerService.previewThreshold(id);
  }

  previewConsumer(id: string): ImageConsumer | null {
    return this.consumerService.previewConsumer(id);
  }

  setMode(id: string, mode: ConsumerMode, by?: string): ConsumerStatus {
    return this.consumerService.setMode(id, mode, by);
  }

  disableSwitching(id: string): void {
    this.consumerService.disableSwitching(id);
  }

  saveConsumerSettings(id: string, settings: SettingValues): ConsumerDetail {
    return this.consumerService.saveSettings(id, settings);
  }

  setOrder(order: readonly string[]): ConsumerList {
    return this.consumerService.setOrder(order);
  }
}
