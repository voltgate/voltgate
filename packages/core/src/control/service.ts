// Regelung: Zyklus im Takt `cycleInterval`, Zustand der Verbraucher, Sicherheit, Handschaltung,
// Entscheidungs-Log, WS-Themen `control` (jeder Zyklus) und `consumers` (bei Änderung) sowie die
// API-Operationen
import type { Clock } from "@voltgate/sdk";
import {
  assetCapability,
  errorMessage,
  HttpError,
  type Listeners,
  realFloor,
} from "@voltgate/sdk/internal";
import type {
  AppliedDirective,
  BatteryDecision,
  CommandBody,
  ConsumerDetail,
  ConsumerList,
  ConsumerMode,
  ConsumerStatus,
  ControlSettings,
  ControlSummary,
  CycleInputs,
  Decision,
  DecisionEntry,
  DecisionQuery,
  ImageCharger,
  ImageConsumer,
  LimitLoad,
  OutlookThreshold,
  Reason,
  SettingValues,
  SiteNode,
  ShadowStatus,
} from "@voltgate/sdk/schema";
import { within } from "../clock.js";
import type { SettingsRepo } from "../db/settings-repo.js";
import { COMMAND_TIMEOUT_MS } from "../devices/commands.js";
import type { DeviceManager } from "../devices/device-manager.js";
import { listenersOf } from "../listeners.js";
import type { CoreLogger } from "../logger.js";
import type { EventHub } from "../server/events.js";
import type { SiteService } from "../site/service.js";
import {
  allocate,
  chargerBounds,
  needOf,
  outlookThreshold,
  type AllocConsumer,
  type AllocResult,
} from "./allocator.js";
import { limitLoads, limitNames, type Headrooms } from "./circuits.js";
import type { ConsumerState } from "./consumer-state.js";
import { ConsumerStates } from "./consumer-states.js";
import {
  assertSafeState,
  consumersOf,
  effectiveSettings,
  kindOf,
  type ControlConsumer,
} from "./consumers.js";
import { ControlStore } from "./control-store.js";
import {
  allocationConsumers,
  allocationInput,
  chargerInput,
  cycleHeadrooms,
  cycleInputs,
  CycleTimer,
  gridNode,
  gridReading,
  isReachable,
  loadEstimates,
  observationOf,
  type CycleState,
  type DirectiveSource,
} from "./cycle.js";
import { logCycle } from "./cycle-log.js";
import { DecisionLog } from "./decision-log.js";
import { LimitWatch } from "./limit-watch.js";
import { ManualSwitches } from "./manual-switches.js";
import { CommandPreview } from "./preview.js";
import { buildImage, numberOf, readerOf, readingOf, type ProcessImage } from "./process-image.js";
import { applySafety, GridWatch, type SafetyResult } from "./safety.js";
import { shadowStatus, trackShadow } from "./shadow.js";
import { StartupGate } from "./startup.js";
import { StorageControl, type CycleStorages } from "./storage-control.js";
import { CommandWriter, HOLD_AFTER_MODE_MS } from "./write.js";

export const CONTROL_TOPIC = "control";
export const CONSUMERS_TOPIC = "consumers";

export type { DirectiveSource } from "./cycle.js";

const NO_INPUTS: CycleInputs = { grid: null, pv: null, battery: null, reserve: 0, available: null };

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
  private readonly gridWatch = new GridWatch();
  private readonly limitWatch = new LimitWatch();
  private readonly startup = new StartupGate();
  private readonly last = new Map<string, Decision>();
  /** Wirksame Vorgaben des letzten Zyklus */
  private directives: AppliedDirective[] = [];
  private summary: ControlSummary | null = null;
  private image: ProcessImage | null = null;
  private cycleNo = 0;
  private consumersKey = "";
  private pauseKey: string | null = null;
  private unsubscribe: (() => void) | null = null;
  private readonly cycleListeners: Listeners;

  constructor(private readonly opts: ControlServiceOptions) {
    this.store = new ControlStore(opts.settings);
    this.states = new ConsumerStates(this.store, opts.clock);
    this.cycleListeners = listenersOf(opts.logger, "cycle");
    const execute = (device: string, body: CommandBody) =>
      opts.devices.command(device, body, { source: "control" });
    this.writer = new CommandWriter(execute, opts.logger, {
      clock: opts.clock,
      entries: readerOf(opts.devices),
      onPhaseAbort: (consumer) => this.states.blockPhases(consumer),
    });
    this.preview = new CommandPreview(opts.logger, (id, action, now) =>
      this.writer.isHeld(id, action, now),
    );
    this.storages = new StorageControl({ ...opts, writer: this.writer, preview: this.preview });
    this.timer = new CycleTimer(opts.clock, opts.logger, () => this.runCycle());
    this.manual = this.createManual();
    opts.events.register(CONTROL_TOPIC, () => this.summary);
    opts.events.register(CONSUMERS_TOPIC, () => this.consumers());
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
      if (this.store.settings().dryRun) return;
      await this.storages.shutdown(this.opts.site.get().nodes, timeoutMs);
    } catch (err) {
      this.opts.logger.error("control shutdown failed", { error: errorMessage(err) });
    }
  }

  /** Nach jedem Zyklus (z. B. Historie); Fehler eines Listeners stören die Regelung nicht */
  onCycle(listener: () => void): () => void {
    return this.cycleListeners.add(listener);
  }

  health() {
    return { cycle: this.timer.health(), dryRun: this.store.settings().dryRun };
  }

  /** Grund der Pause im letzten Zyklus (z. B. `core.reason.gridStale`), sonst `null` */
  pause(): Reason | null {
    return this.summary?.pause ?? null;
  }

  settings(): ControlSettings {
    return this.store.settings();
  }

  /** Speichert; ein neuer Takt gilt sofort, das Ende des Schattenbetriebs beginnt mit der Startphase */
  saveSettings(input: unknown): ControlSettings {
    const before = this.store.settings();
    const saved = this.store.saveSettings(input);
    if (saved.dryRun && !before.dryRun) this.storages.requestNormalize();
    if (!saved.dryRun && before.dryRun) this.restartStartup();
    trackShadow(this.store, this.opts.clock.now());
    this.opts.logger.info("control settings changed", { ...saved });
    if (saved.cycleInterval !== before.cycleInterval) this.start();
    this.publishConsumers();
    return saved;
  }

  /** Die ersten Zyklen nach dem Schattenbetrieb schalten nicht: Zustände stammen aus der Simulation */
  private restartStartup(): void {
    this.startup.reset();
    this.opts.logger.info("startup phase restarted");
  }

  /** Schattenbetrieb: seit wann, Entscheidungen der letzten 24 h, Link zur Checkliste */
  shadow(): ShadowStatus {
    return shadowStatus(this.store, this.log, this.opts.clock.now());
  }

  decisions(query: DecisionQuery): DecisionEntry[] {
    return this.log.list(query);
  }

  consumers(): ConsumerList {
    const image = this.currentImage();
    const nodes = this.opts.site.get().nodes;
    const dryRun = this.store.settings().dryRun;
    const list = consumersOf(nodes, this.store).map((c) => this.status(c, nodes, image, dryRun));
    return { dryRun, consumers: list };
  }

  consumer(id: string): ConsumerDetail {
    const consumer = this.findStatus(id);
    return {
      consumer,
      settings: effectiveSettings(this.store.consumerSettings(id), consumer.kind),
    };
  }

  /**
   * Einschaltschwelle im Modus Smart mit derselben Formel wie die Verteilung (`outlookThreshold`):
   * aktuelle Einstellungen, gelernte Leistung, Wallbox aus dem letzten Abbild; `null` für unbekannte
   * und nur gemessene Verbraucher
   */
  threshold(id: string): OutlookThreshold | null {
    const consumer = this.controlConsumer(id);
    return consumer ? this.thresholdOf(consumer, this.currentImage()) : null;
  }

  /** Schwelle wie `threshold`, aber mit der Art „als ob erlaubt“ (Vorschau des Gerätedetails) */
  previewThreshold(id: string): OutlookThreshold | null {
    const consumer = this.asIfAllowed(id);
    return consumer ? this.thresholdOf(consumer, this.currentImage()) : null;
  }

  /**
   * Eintrag des Verbrauchers im Abbild der Strategien, wie er mit „Schalten erlauben“ stünde: Art aus
   * der Capability „als ob erlaubt“, Zustand und Leistung aus dem letzten Abbild, bei Wallboxen die
   * Grenzen wie in der Verteilung. Nur für `strategy.outlook`, nie für Regelung oder Befehle
   * (→ ADR-015). Mit Erlaubnis gleich dem echten Eintrag; `null` für unbekannte Verbraucher.
   */
  previewConsumer(id: string): ImageConsumer | null {
    const consumer = this.asIfAllowed(id);
    if (!consumer) return null;
    const image = this.currentImage();
    const charger = isReachable(consumer, image) ? this.previewBounds(consumer, image) : null;
    return this.states.imageConsumer(consumer, image, charger);
  }

  private controlConsumer(id: string): ControlConsumer | null {
    const nodes = this.opts.site.get().nodes;
    return consumersOf(nodes, this.store).find((each) => each.node.id === id) ?? null;
  }

  /** Verbraucher mit der Art, die er mit „Schalten erlauben“ hätte */
  private asIfAllowed(id: string): ControlConsumer | null {
    const consumer = this.controlConsumer(id);
    const device = consumer?.node.device;
    if (!consumer || device === undefined) return consumer;
    const provides = this.opts.devices.providesMap().get(device);
    const capability = assetCapability("consumer", true, provides);
    if (capability === null) return consumer;
    return { ...consumer, kind: kindOf({ ...consumer.node, capability }) };
  }

  /** Einschaltschwelle mit derselben Formel wie die Verteilung; `null` für nur gemessene */
  private thresholdOf(consumer: ControlConsumer, image: ProcessImage): OutlookThreshold | null {
    const { id } = consumer.node;
    if (consumer.kind === "meter") return null;
    const charger = consumer.kind === "charger" ? chargerInput(image, id) : undefined;
    const learnedPower = this.states.get(id)?.learnedPower ?? null;
    return outlookThreshold({ params: consumer.params, learnedPower, charger });
  }

  /** Grenzen einer Wallbox wie in der Verteilung (`chargerBounds`), sonst `null` */
  private previewBounds(consumer: ControlConsumer, image: ProcessImage): ImageCharger | null {
    if (consumer.kind !== "charger") return null;
    const learnedPower = this.states.get(consumer.node.id)?.learnedPower ?? null;
    const charger = chargerInput(image, consumer.node.id);
    return chargerBounds({ params: consumer.params, learnedPower, charger });
  }

  /** Modus und Begründung eines Speichers im letzten Zyklus; `null`, solange er nicht geführt ist */
  batteryDecision(id: string): Pick<BatteryDecision, "mode" | "reason"> | null {
    const found = this.summary?.batteries.find((battery) => battery.storage === id);
    return found ? { mode: found.mode, reason: found.reason } : null;
  }

  /**
   * Wirkt im nächsten Zyklus; beendet eine Handschaltung, gegenläufige Entscheidungen warten 2 s.
   * Ohne „Schalten erlauben“ (Art `meter`) 409 `switching-not-allowed`.
   */
  /** `by`: Urheber fürs Log (Benutzer bzw. `token:<id>`) */
  setMode(id: string, mode: ConsumerMode, by?: string): ConsumerStatus {
    if (this.findStatus(id).kind === "meter")
      throw new HttpError(409, "switching-not-allowed", `Switching ${id} is not allowed`, { id });
    this.store.setMode(id, mode);
    this.manual.cancel(id);
    if (mode !== "smart") this.writer.hold(id, mode, this.opts.clock.now() + HOLD_AFTER_MODE_MS);
    this.opts.logger.info("consumer mode changed", { consumer: id, mode, ...(by && { by }) });
    this.publishConsumers();
    return this.findStatus(id);
  }

  /** „Schalten erlauben“ eines Verbrauchers aus: Modus „Aus“, Handschaltung beenden, kein Befehl */
  disableSwitching(id: string): void {
    if (!consumersOf(this.opts.site.get().nodes, this.store).some((c) => c.node.id === id)) return;
    this.store.setMode(id, "off");
    this.manual.cancel(id);
    this.opts.logger.info("consumer mode changed", { consumer: id, mode: "off" });
    this.publishConsumers();
  }

  /** Eine neue Nennleistung verwirft die gelernte; ein geleertes Feld behält sie, weil sie dann gilt */
  saveConsumerSettings(id: string, settings: SettingValues): ConsumerDetail {
    assertSafeState(this.findStatus(id).kind, settings);
    const before = this.store.consumerSettings(id).nominalPower;
    const { nominalPower } = this.store.saveConsumerSettings(id, settings);
    if (typeof nominalPower === "number" && nominalPower !== before) this.states.forgetLearned(id);
    this.opts.logger.info("consumer settings changed", { consumer: id });
    this.publishConsumers();
    return this.consumer(id);
  }

  /** Prioritäten: alle genannten Verbraucher müssen existieren */
  setOrder(order: readonly string[]): ConsumerList {
    const ids = new Set(consumersOf(this.opts.site.get().nodes, this.store).map((c) => c.node.id));
    const unknown = order.filter((id) => !ids.has(id));
    if (unknown.length > 0) throw consumerNotFound(unknown[0] ?? "");
    this.store.setOrder(order);
    this.opts.logger.info("consumer order changed", { order: order.join(",") });
    this.publishConsumers();
    return this.consumers();
  }

  /** Ein Zyklus (öffentlich für Tests) */
  async runCycle(): Promise<void> {
    this.manual.expire(this.opts.clock.now());
    const cycle = this.readInputs();
    this.states.observe(cycle);
    const directives = await this.collectDirectives(cycle);
    const result = this.decide(cycle, directives);
    const runs = this.states.runs(cycle);
    const storages = this.storages.decide({ cycle, directives, result, runs });
    this.apply(cycle, result, storages);
    this.record(cycle, result, { directives, batteries: storages.batteries });
    this.states.persist(cycle.consumers);
    this.cycleListeners.notify();
  }

  /** Fehlergrenze der Strategien: ein Fehler kostet nur die Vorgaben dieses Zyklus */
  private async collectDirectives(cycle: CycleState): Promise<AppliedDirective[]> {
    const source = this.opts.strategies;
    if (!source) return [];
    try {
      const { nodes, image } = cycle;
      const consumers = this.states.imageConsumers(cycle);
      return await source.collect({ nodes, image, consumers, dryRun: cycle.settings.dryRun });
    } catch (err) {
      this.opts.logger.error("strategies failed", { error: errorMessage(err) });
      return [];
    }
  }

  private createManual(): ManualSwitches {
    const { clock, logger, timezone } = this.opts;
    return new ManualSwitches({
      ...{ store: this.store, writer: this.writer, log: this.log, clock, logger, timezone },
      consumers: () => consumersOf(this.opts.site.get().nodes, this.store),
      last: () => ({ cycle: this.cycleNo, inputs: this.summary?.inputs ?? NO_INPUTS }),
      changed: () => this.publishConsumers(),
    });
  }

  private readInputs(): CycleState {
    const nodes = this.opts.site.get().nodes;
    const settings = this.store.settings();
    const image = buildImage(nodes, readerOf(this.opts.devices), this.opts.clock.now());
    this.image = image;
    const mismatched = new Set(
      nodes.flatMap((node) =>
        node.device !== undefined && this.opts.devices.isMismatched(node.device)
          ? [node.device]
          : [],
      ),
    );
    return { nodes, consumers: consumersOf(nodes, this.store), settings, image, mismatched };
  }

  /** Netzwert prüfen, verteilen, Sicherheit und Startphase anwenden */
  private decide(cycle: CycleState, directives: AppliedDirective[]): SafetyResult {
    const consumers = allocationConsumers(cycle, this.states.all(), directives);
    const reading = gridReading(cycle);
    const grid = this.gridWatch.update(reading, cycle.image.ts);
    const started = this.startup.passed(grid.good, cycle.image.ts);
    const value = grid.good && typeof reading?.value === "number" ? reading.value : null;
    const headrooms = cycleHeadrooms(cycle, consumers, grid.good);
    return applySafety({
      result: value === null ? null : this.allocate(cycle, consumers, value, headrooms),
      ...{ consumers, grid, gridName: this.gridName(cycle), started },
      ...{ headrooms, now: cycle.image.ts },
      holdAfterStaleMs: cycle.settings.holdAfterStale * 1000,
    });
  }

  private allocate(
    cycle: CycleState,
    consumers: AllocConsumer[],
    grid: number,
    headrooms: Headrooms,
  ): AllocResult {
    const result = allocate(allocationInput(cycle, consumers, grid, headrooms));
    const isOn = (id: string) => this.states.isOn(id);
    const reachable = (id: string) => consumers.some((c) => c.id === id && c.reachable);
    return { ...result, decisions: this.manual.revert(result.decisions, isOn, reachable) };
  }

  /** Name des Netzzählers (Gerät, sonst Knoten); `null` ohne Netzanschluss */
  private gridName(cycle: CycleState): string | null {
    const node = gridNode(cycle);
    if (!node) return null;
    const device = this.opts.devices.list().find((each) => each.id === node.device);
    return device?.name ?? node.name;
  }

  /**
   * Zeiten übernehmen; im dry-run gilt die Entscheidung als Zustand, sonst gehen Befehle raus.
   * `dryRun` wird neu gelesen: Wer während des Zyklus umschaltet, bekommt keine Befehle mehr.
   */
  private apply(cycle: CycleState, result: SafetyResult, storages: CycleStorages): void {
    this.last.clear();
    this.storages.forget(cycle.nodes);
    for (const decision of result.decisions) this.applyOne(cycle, decision, result);
    if (result.active || result.safe) this.logLimits(result.violations);
    this.storages.apply(storages.batteries, cycle.settings.dryRun);
    this.logPause(result.pause);
    if (this.store.settings().dryRun) {
      this.previewConsumers(cycle, result);
      this.storages.previewCommands(cycle, result, storages);
      this.storages.normalizeForDryRun(cycle.nodes);
      return;
    }
    this.storages.cancelNormalize();
    this.preview.reset();
    this.writer.write(result.decisions, cycle.consumers, cycle.image);
    this.storages.write(cycle, result, storages);
  }

  /**
   * Schattenbetrieb: Befehle loggen, die außerhalb gesendet würden. Ohne Verteilung (Halten,
   * Startphase) behalten die Verbraucher ihren Zustand; dann zählen nur geänderte Entscheidungen.
   */
  private previewConsumers(cycle: CycleState, result: SafetyResult): void {
    const decisions = result.active ? result.decisions : result.decisions.filter((d) => d.changed);
    this.preview.consumers(decisions, cycle.consumers, cycle.image);
  }

  private applyOne(cycle: CycleState, decision: Decision, result: SafetyResult): void {
    const id = decision.consumer;
    const state = this.states.get(id);
    if (!state) return;
    const switched = decision.changed && (decision.action === "on") !== state.on;
    if (switched) this.logSwitch(cycle, decision, state, result.available ?? 0);
    this.states.apply(decision, result.timers.get(id), cycle);
    this.last.set(id, decision);
  }

  private logSwitch(
    cycle: CycleState,
    decision: Decision,
    state: ConsumerState,
    available: number,
  ) {
    const consumer = cycle.consumers.find((c) => c.node.id === decision.consumer);
    const alloc =
      consumer && allocationConsumers({ ...cycle, consumers: [consumer] }, this.states.all());
    const need = alloc?.[0] ? needOf(alloc[0]) : null;
    this.opts.logger.info("consumer switched", {
      consumer: decision.consumer,
      from: state.on ? "on" : "off",
      to: decision.action,
      reason: decision.reason.key,
      available,
      need: need ?? undefined,
      dryRun: cycle.settings.dryRun,
    });
  }

  /** Verletzte Grenzen der Stromkreise beim Beginn und beim Ende loggen, nicht je Zyklus */
  private logLimits(violations: SafetyResult["violations"]): void {
    const { started, ended } = this.limitWatch.update(violations);
    for (const violation of started)
      this.opts.logger.warn("circuit limit exceeded", { ...violation });
    for (const violation of ended) this.opts.logger.info("circuit limit ok", { ...violation });
  }

  /** Pause der Regelung (fehlender Netzwert) einmal beim Beginn und beim Ende loggen */
  private logPause(pause: Reason | null): void {
    const key = pause?.key ?? null;
    if (key === this.pauseKey) return;
    if (pause) this.opts.logger.warn("control paused", { reason: pause.key, ...pause.params });
    else this.opts.logger.info("control resumed", { after: this.pauseKey ?? "" });
    this.pauseKey = key;
  }

  private record(
    cycle: CycleState,
    result: SafetyResult,
    strategies: { directives: AppliedDirective[]; batteries: BatteryDecision[] },
  ): void {
    this.cycleNo++;
    this.directives = strategies.directives;
    const { decisions, pause } = result;
    const base = { cycle: this.cycleNo, ts: cycle.image.ts, dryRun: cycle.settings.dryRun };
    const inputs = cycleInputs(cycle, result.available);
    const entry = { ...base, inputs, ...strategies, decisions };
    this.log.add(entry);
    if (this.opts.logger.isDebug) logCycle(this.opts.logger, entry, pause);
    const limits = result.active ? this.limitLoads(cycle, result.limiting) : [];
    this.summary = { ...base, inputs, decisions, ...strategies, pause, limits };
    this.opts.events.publish(CONTROL_TOPIC, this.summary);
    this.publishConsumers();
  }

  /** Auslastung der Grenzen mit denselben Schätzungen wie in der Verteilung */
  private limitLoads(cycle: CycleState, limiting: readonly string[]): LimitLoad[] {
    const estimates = loadEstimates(allocationConsumers(cycle, this.states.all()));
    return limitLoads(cycle.nodes, cycle.image, limiting, estimates);
  }

  /** Nur bei Änderung veröffentlichen */
  private publishConsumers(): void {
    const list = this.consumers();
    const key = JSON.stringify(list);
    if (key === this.consumersKey) return;
    this.consumersKey = key;
    this.opts.events.publish(CONSUMERS_TOPIC, list);
  }

  private currentImage(): ProcessImage {
    return (
      this.image ??
      buildImage(this.opts.site.get().nodes, readerOf(this.opts.devices), this.opts.clock.now())
    );
  }

  private findStatus(id: string): ConsumerStatus {
    const status = this.consumers().consumers.find((consumer) => consumer.id === id);
    if (!status) throw consumerNotFound(id);
    return status;
  }

  private status(
    consumer: ControlConsumer,
    nodes: readonly SiteNode[],
    image: ProcessImage,
    dryRun: boolean,
  ): ConsumerStatus {
    const { id, name, device } = consumer.node;
    const state = this.states.get(id);
    const { kind, priority, manual } = consumer;
    const quality = readingOf(image, id, "meter.power@1", "power")?.quality ?? null;
    return {
      ...{ id, name, kind, device: device ?? null, priority, mode: consumer.baseMode, manual },
      ...this.controlStatus(consumer, image, dryRun, quality),
      ...{ power: observationOf(consumer, image).power, quality },
      current: kind === "charger" ? numberOf(image, id, "charger@1", "current") : null,
      ...{ learnedPower: state?.learnedPower ?? null, circuits: limitNames(nodes, id) },
      sessionEnergy: Math.round(state?.sessionEnergy ?? 0),
      ...{ directive: this.directiveOf(consumer), threshold: this.thresholdOf(consumer, image) },
    };
  }

  /** Vorgabe, die im letzten Zyklus wirkte (nur im Modus Smart) */
  private directiveOf(consumer: ControlConsumer): AppliedDirective | null {
    if (consumer.mode !== "smart") return null;
    const id = consumer.node.id;
    return this.directives.find((d) => d.target === id && d.kind !== "battery-mode") ?? null;
  }

  /** Zustand, Begründung und Erreichbarkeit; nur gemessene Verbraucher ohne Zustand */
  private controlStatus(
    consumer: ControlConsumer,
    image: ProcessImage,
    dryRun: boolean,
    quality: ConsumerStatus["quality"],
  ): Pick<ConsumerStatus, "on" | "reason" | "reachable"> {
    const { id } = consumer.node;
    if (consumer.kind === "meter") return { on: null, reason: null, reachable: quality === "good" };
    const on = dryRun ? this.states.isOn(id) : observationOf(consumer, image).on;
    return {
      on,
      reason: this.last.get(id)?.reason ?? null,
      reachable: isReachable(consumer, image),
    };
  }
}

function consumerNotFound(id: string): HttpError {
  return new HttpError(404, "consumer-not-found", `Consumer ${id} not found`, { id });
}
