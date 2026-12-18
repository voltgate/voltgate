// Regelung: Zyklus im Takt `cycleInterval`, Zustand der Verbraucher, Sicherheit, Handschaltung,
// Entscheidungs-Log, WS-Themen `control` (jeder Zyklus) und `consumers` (bei Änderung) sowie die
// API-Operationen
import type { Clock } from "@voltgate/sdk";
import { errorMessage, HttpError } from "@voltgate/sdk/internal";
import type {
  AppliedDirective,
  BatteryDecision,
  BatteryMode,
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
  ImageConsumer,
  Reason,
  SettingValues,
  SiteNode,
  ShadowStatus,
} from "@voltgate/sdk/schema";
import type { SettingsRepo } from "../db/settings-repo.js";
import type { DeviceManager } from "../devices/device-registry.js";
import type { CoreLogger } from "../logger.js";
import type { EventHub } from "../server/events.js";
import type { SiteService } from "../site/service.js";
import { allocate, needOf, type AllocConsumer, type AllocResult } from "./allocator.js";
import { batteryDecisions } from "./battery.js";
import { limitLoads, limitNames } from "./circuits.js";
import { applyDecision, initialState, observe, type ConsumerState } from "./consumer-state.js";
import { consumersOf, type ControlConsumer } from "./consumers.js";
import { ControlStore } from "./control-store.js";
import {
  allocationConsumers,
  allocationInput,
  cycleInputs,
  CycleTimer,
  gridNode,
  gridReading,
  isReachable,
  observationOf,
  type CycleState,
} from "./cycle.js";
import { DecisionLog } from "./decision-log.js";
import { ManualSwitches } from "./manual-switches.js";
import { buildImage, numberOf, readingOf, type ProcessImage } from "./process-image.js";
import { applySafety, GridWatch, type SafetyResult } from "./safety.js";
import { shadowStatus, trackShadow } from "./shadow.js";
import { StartupGate } from "./startup.js";
import type { CollectInput } from "./strategies.js";
import { CommandWriter, HOLD_AFTER_MODE_MS } from "./write.js";

export const CONTROL_TOPIC = "control";
export const CONSUMERS_TOPIC = "consumers";

const NO_INPUTS: CycleInputs = { grid: null, pv: null, battery: null, reserve: 0, available: null };

/** Vorgaben der Strategien (`StrategyService`) */
export interface DirectiveSource {
  collect(input: CollectInput): Promise<AppliedDirective[]>;
  /** Speicher, die Ziel einer aktiven Strategie sind */
  storageTargets(nodes: readonly SiteNode[]): Set<string>;
}

export interface ControlServiceOptions {
  settings: SettingsRepo;
  site: SiteService;
  devices: DeviceManager;
  events: EventHub;
  clock: Clock;
  logger: CoreLogger;
  strategies?: DirectiveSource;
}

export class ControlService {
  readonly store: ControlStore;
  readonly log = new DecisionLog();
  private readonly writer: CommandWriter;
  private readonly timer: CycleTimer;
  private readonly manual: ManualSwitches;
  private readonly gridWatch = new GridWatch();
  private readonly startup = new StartupGate();
  private states = new Map<string, ConsumerState>();
  private readonly last = new Map<string, Decision>();
  /** Wirksame Vorgaben des letzten Zyklus */
  private directives: AppliedDirective[] = [];
  /** Entschiedener Speichermodus (im dry-run der Zustand) */
  private readonly batteryModes = new Map<string, BatteryMode>();
  private summary: ControlSummary | null = null;
  private image: ProcessImage | null = null;
  private cycleNo = 0;
  private consumersKey = "";
  private pauseKey: string | null = null;
  private unsubscribe: (() => void) | null = null;
  private readonly cycleListeners = new Set<() => void>();

  constructor(private readonly opts: ControlServiceOptions) {
    this.store = new ControlStore(opts.settings);
    const execute = (device: string, body: Parameters<DeviceManager["command"]>[1]) =>
      opts.devices.command(device, body);
    this.writer = new CommandWriter(execute, opts.logger);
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

  /** Nach jedem Zyklus (z. B. Historie); Fehler eines Listeners stören die Regelung nicht */
  onCycle(listener: () => void): () => void {
    this.cycleListeners.add(listener);
    return () => this.cycleListeners.delete(listener);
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

  /** Speichert; ein neuer Takt gilt sofort */
  saveSettings(input: unknown): ControlSettings {
    const before = this.store.settings();
    const saved = this.store.saveSettings(input);
    trackShadow(this.store, this.opts.clock.now());
    this.opts.logger.info("control settings changed", { ...saved });
    if (saved.cycleInterval !== before.cycleInterval) this.start();
    this.publishConsumers();
    return saved;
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
    return { consumer, settings: this.store.consumerSettings(id) };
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

  saveConsumerSettings(id: string, settings: SettingValues): ConsumerDetail {
    this.findStatus(id);
    this.store.saveConsumerSettings(id, settings);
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
    this.observeAll(cycle);
    const directives = await this.collectDirectives(cycle);
    const result = this.decide(cycle, directives);
    const batteries = result.active ? this.decideBatteries(cycle, directives) : [];
    this.apply(cycle, result, batteries);
    this.record(cycle, result, { directives, batteries });
    this.notifyCycle();
  }

  /** Fehlergrenze der Strategien: ein Fehler kostet nur die Vorgaben dieses Zyklus */
  private async collectDirectives(cycle: CycleState): Promise<AppliedDirective[]> {
    const source = this.opts.strategies;
    if (!source) return [];
    try {
      const { nodes, image } = cycle;
      const consumers = this.imageConsumers(cycle);
      return await source.collect({ nodes, image, consumers, dryRun: cycle.settings.dryRun });
    } catch (err) {
      this.opts.logger.error("strategies failed", { error: errorMessage(err) });
      return [];
    }
  }

  /** Zustand der geregelten Verbraucher für das Abbild der Strategien */
  private imageConsumers(cycle: CycleState): ImageConsumer[] {
    return cycle.consumers.map((consumer) => {
      const { id } = consumer.node;
      const observation = observationOf(consumer, cycle.image);
      return {
        ...{ id, kind: consumer.kind, priority: consumer.priority, mode: consumer.mode },
        on: consumer.kind === "meter" ? null : (this.states.get(id)?.on ?? null),
        power: observation.power,
        reachable: isReachable(consumer, cycle.image),
      };
    });
  }

  private decideBatteries(cycle: CycleState, directives: AppliedDirective[]): BatteryDecision[] {
    const targeted = this.opts.strategies?.storageTargets(cycle.nodes) ?? new Set<string>();
    const { nodes, image } = cycle;
    const dryRun = cycle.settings.dryRun;
    return batteryDecisions({
      nodes,
      image,
      directives,
      targeted,
      virtual: this.batteryModes,
      dryRun,
    });
  }

  private notifyCycle(): void {
    for (const listener of this.cycleListeners) {
      try {
        listener();
      } catch (err) {
        // Grenze für Listener: loggen, die Regelung läuft weiter
        this.opts.logger.error("cycle listener failed", { error: errorMessage(err) });
      }
    }
  }

  private createManual(): ManualSwitches {
    const { clock, logger } = this.opts;
    return new ManualSwitches({
      ...{ store: this.store, writer: this.writer, log: this.log, clock, logger },
      consumers: () => consumersOf(this.opts.site.get().nodes, this.store),
      last: () => ({ cycle: this.cycleNo, inputs: this.summary?.inputs ?? NO_INPUTS }),
      changed: () => this.publishConsumers(),
    });
  }

  private readInputs(): CycleState {
    const nodes = this.opts.site.get().nodes;
    const settings = this.store.settings();
    const image = buildImage(nodes, this.read, this.opts.clock.now());
    this.image = image;
    return { nodes, consumers: consumersOf(nodes, this.store), settings, image };
  }

  private readonly read = (device: string, capability: string) =>
    this.opts.devices.datapoints.entries({ device, capability });

  /** Gerätezustand übernehmen (nicht im dry-run), Leistung lernen, Energie zählen */
  private observeAll(cycle: CycleState): void {
    const next = new Map<string, ConsumerState>();
    const follow = !cycle.settings.dryRun;
    for (const consumer of cycle.consumers) {
      const previous = this.states.get(consumer.node.id) ?? initialState();
      const observation = observationOf(consumer, cycle.image);
      next.set(consumer.node.id, observe(previous, observation, cycle.image.ts, follow));
    }
    this.states = next;
  }

  /** Netzwert prüfen, verteilen, Sicherheit und Startphase anwenden */
  private decide(cycle: CycleState, directives: AppliedDirective[]): SafetyResult {
    const consumers = allocationConsumers(cycle, this.states, directives);
    const reading = gridReading(cycle);
    const grid = this.gridWatch.update(reading, cycle.image.ts);
    const started = this.startup.passed(grid.good);
    const value = grid.good && typeof reading?.value === "number" ? reading.value : null;
    return applySafety({
      result: value === null ? null : this.allocate(cycle, consumers, value),
      ...{ consumers, grid, gridName: this.gridName(cycle), started },
      holdAfterStaleMs: cycle.settings.holdAfterStale * 1000,
    });
  }

  private allocate(cycle: CycleState, consumers: AllocConsumer[], grid: number): AllocResult {
    const result = allocate(allocationInput(cycle, consumers, grid));
    const isOn = (id: string) => this.states.get(id)?.on ?? false;
    return { ...result, decisions: this.manual.revert(result.decisions, isOn) };
  }

  /** Name des Netzzählers (Gerät, sonst Knoten); `null` ohne Netzanschluss */
  private gridName(cycle: CycleState): string | null {
    const node = gridNode(cycle);
    if (!node) return null;
    const device = this.opts.devices.list().find((each) => each.id === node.device);
    return device?.name ?? node.name;
  }

  /** Zeiten übernehmen; im dry-run gilt die Entscheidung als Zustand, sonst gehen Befehle raus */
  private apply(cycle: CycleState, result: SafetyResult, batteries: BatteryDecision[]): void {
    this.last.clear();
    for (const decision of result.decisions) this.applyOne(cycle, decision, result);
    for (const violation of result.violations) {
      this.opts.logger.warn("circuit limit exceeded", { ...violation, mode: "on" });
    }
    this.applyBatteries(batteries, cycle.settings.dryRun);
    this.logPause(result.pause);
    if (cycle.settings.dryRun) return;
    this.writer.write(result.decisions, cycle.consumers, cycle.image);
    this.writer.writeBatteries(batteries, cycle.nodes);
    if (result.safe) this.writer.normalizeBatteries(cycle.nodes, cycle.image);
  }

  /** Wechsel des Speichermodus loggen und merken */
  private applyBatteries(batteries: BatteryDecision[], dryRun: boolean): void {
    for (const { storage, mode, changed, reason } of batteries) {
      if (changed)
        this.opts.logger.info("battery mode", { storage, mode, reason: reason.key, dryRun });
      this.batteryModes.set(storage, mode);
    }
  }

  private applyOne(cycle: CycleState, decision: Decision, result: SafetyResult): void {
    const id = decision.consumer;
    const state = this.states.get(id);
    if (!state) return;
    const timed = { ...state, ...result.timers.get(id) };
    const switched = decision.changed && (decision.action === "on") !== state.on;
    if (switched) this.logSwitch(cycle, decision, state, result.available ?? 0);
    const dryRun = cycle.settings.dryRun;
    this.states.set(id, dryRun ? applyDecision(timed, decision, cycle.image.ts) : timed);
    this.last.set(id, decision);
  }

  private logSwitch(
    cycle: CycleState,
    decision: Decision,
    state: ConsumerState,
    available: number,
  ) {
    const consumer = cycle.consumers.find((c) => c.node.id === decision.consumer);
    const alloc = consumer && allocationConsumers({ ...cycle, consumers: [consumer] }, this.states);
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
    this.log.add({ ...base, inputs, ...strategies, decisions });
    const limits = result.active ? limitLoads(cycle.nodes, cycle.image, result.limiting) : [];
    this.summary = { ...base, inputs, decisions, ...strategies, pause, limits };
    this.opts.events.publish(CONTROL_TOPIC, this.summary);
    this.publishConsumers();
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
    return this.image ?? buildImage(this.opts.site.get().nodes, this.read, this.opts.clock.now());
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
      directive: this.directiveOf(consumer),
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
    const on = dryRun ? (this.states.get(id)?.on ?? false) : observationOf(consumer, image).on;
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
