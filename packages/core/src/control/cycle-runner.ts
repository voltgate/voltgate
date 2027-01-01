// Ablauf eines Regelzyklus: lesen → beobachten → Vorgaben → Verteilung und Sicherheit → anwenden →
// protokollieren. Hält den letzten Zyklus (Abbild, Zusammenfassung, Entscheidungen, Vorgaben) für
// Status, Ausblick und Historie und veröffentlicht das WS-Thema `control`.
import type { Clock } from "@voltgate/sdk";
import { errorMessage, type Listeners } from "@voltgate/sdk/internal";
import type {
  AppliedDirective,
  BatteryDecision,
  ControlSummary,
  CycleInputs,
  Decision,
  LimitLoad,
  Reason,
} from "@voltgate/sdk/schema";
import type { DeviceManager } from "../devices/device-manager.js";
import { listenersOf } from "../listeners.js";
import type { CoreLogger } from "../logger.js";
import type { EventHub } from "../server/events.js";
import type { SiteService } from "../site/service.js";
import { allocate, needOf, type AllocInput, type AllocResult } from "./allocator.js";
import { limitLoads, limitReport } from "./circuits.js";
import type { ConsumerState } from "./consumer-state.js";
import type { ConsumerStates } from "./consumer-states.js";
import { consumersOf, type ControlConsumer } from "./consumers.js";
import type { ControlStore } from "./control-store.js";
import {
  allocationConsumers,
  allocationInput,
  cycleHeadrooms,
  cycleInputs,
  gridNode,
  gridReading,
  loadEstimates,
  type CycleState,
  type DirectiveSource,
} from "./cycle.js";
import { CycleLog } from "./cycle-log.js";
import type { DecisionLog } from "./decision-log.js";
import { LimitWatch } from "./limit-watch.js";
import type { ManualSwitches } from "./manual-switches.js";
import type { CommandPreview } from "./preview.js";
import { buildImage, readerOf, type ProcessImage } from "./process-image.js";
import { applySafety, GridWatch, type SafetyResult } from "./safety.js";
import { StartupGate } from "./startup.js";
import type { CycleStorages, StorageControl } from "./storage-control.js";
import type { CommandWriter } from "./write.js";

export const CONTROL_TOPIC = "control";

const NO_INPUTS: CycleInputs = { grid: null, pv: null, battery: null, reserve: 0, available: null };

export interface CycleRunnerOptions {
  site: SiteService;
  devices: DeviceManager;
  events: EventHub;
  clock: Clock;
  logger: CoreLogger;
  strategies?: DirectiveSource;
  store: ControlStore;
  log: DecisionLog;
  states: ConsumerStates;
  storages: StorageControl;
  manual: ManualSwitches;
  writer: CommandWriter;
  preview: CommandPreview;
  /** Status der Verbraucher nach dem Zyklus veröffentlichen (`ConsumerService`) */
  publishConsumers: () => void;
}

export class CycleRunner {
  private readonly gridWatch = new GridWatch();
  private readonly limitWatch = new LimitWatch();
  private readonly startup = new StartupGate();
  private readonly cycleLog: CycleLog;
  private readonly last = new Map<string, Decision>();
  /** Wirksame Vorgaben des letzten Zyklus */
  private directives: AppliedDirective[] = [];
  private lastSummary: ControlSummary | null = null;
  private image: ProcessImage | null = null;
  private cycleNo = 0;
  private pauseKey: string | null = null;
  private readonly cycleListeners: Listeners;

  constructor(private readonly opts: CycleRunnerOptions) {
    this.cycleListeners = listenersOf(opts.logger, "cycle");
    this.cycleLog = new CycleLog(opts.logger);
  }

  /** Nach jedem Zyklus (z. B. Historie); Fehler eines Listeners stören die Regelung nicht */
  onCycle(listener: () => void): () => void {
    return this.cycleListeners.add(listener);
  }

  /** Letzter Zyklus fürs WS-Thema `control` */
  summary(): ControlSummary | null {
    return this.lastSummary;
  }

  /** Nummer und Eingangswerte des letzten Zyklus */
  lastRun(): { cycle: number; inputs: CycleInputs } {
    return { cycle: this.cycleNo, inputs: this.lastSummary?.inputs ?? NO_INPUTS };
  }

  /** Grund der Pause im letzten Zyklus (z. B. `core.reason.gridStale`), sonst `null` */
  pause(): Reason | null {
    return this.lastSummary?.pause ?? null;
  }

  /** Modus und Begründung eines Speichers im letzten Zyklus; `null`, solange er nicht geführt ist */
  batteryDecision(id: string): Pick<BatteryDecision, "mode" | "reason"> | null {
    const found = this.lastSummary?.batteries.find((battery) => battery.storage === id);
    return found ? { mode: found.mode, reason: found.reason } : null;
  }

  /** Entscheidung des letzten Zyklus für einen Verbraucher */
  decisionOf(id: string): Decision | undefined {
    return this.last.get(id);
  }

  /** Vorgabe, die im letzten Zyklus wirkte (nur im Modus Smart) */
  directiveOf(consumer: ControlConsumer): AppliedDirective | null {
    if (consumer.mode !== "smart") return null;
    const id = consumer.node.id;
    return this.directives.find((d) => d.target === id && d.kind !== "battery-mode") ?? null;
  }

  /** Abbild des letzten Zyklus, vor dem ersten ein frisches */
  currentImage(): ProcessImage {
    return (
      this.image ??
      buildImage(this.opts.site.get().nodes, readerOf(this.opts.devices), this.opts.clock.now())
    );
  }

  /** Die ersten Zyklen nach dem Schattenbetrieb schalten nicht: Zustände stammen aus der Simulation */
  restartStartup(): void {
    this.startup.reset();
    this.opts.logger.info("startup phase restarted");
  }

  /**
   * Ein Zyklus; die Reihenfolge gehört zum Verhalten: Handschaltungen beenden, lesen, beobachten,
   * Vorgaben holen, entscheiden, anwenden, protokollieren, Schutzzeiten speichern, Listener rufen
   */
  async run(): Promise<void> {
    this.opts.manual.expire(this.opts.clock.now());
    const cycle = this.readInputs();
    this.opts.states.observe(cycle);
    const directives = await this.collectDirectives(cycle);
    const result = this.decide(cycle, directives);
    const runs = this.opts.states.runs(cycle);
    const storages = this.opts.storages.decide({ cycle, directives, result, runs });
    this.apply(cycle, result, storages);
    this.opts.storages.logGridCharges(cycle, storages, result.pause);
    this.record(cycle, result, { directives, batteries: storages.batteries });
    this.opts.states.persist(cycle.consumers);
    this.cycleListeners.notify();
  }

  /** Fehlergrenze der Strategien: ein Fehler kostet nur die Vorgaben dieses Zyklus */
  private async collectDirectives(cycle: CycleState): Promise<AppliedDirective[]> {
    const source = this.opts.strategies;
    if (!source) return [];
    try {
      const { nodes, image } = cycle;
      const consumers = this.opts.states.imageConsumers(cycle);
      return await source.collect({ nodes, image, consumers, dryRun: cycle.settings.dryRun });
    } catch (err) {
      this.opts.logger.error("strategies failed", { error: errorMessage(err) });
      return [];
    }
  }

  private readInputs(): CycleState {
    const nodes = this.opts.site.get().nodes;
    const settings = this.opts.store.settings();
    const image = buildImage(nodes, readerOf(this.opts.devices), this.opts.clock.now());
    this.image = image;
    const mismatched = new Set(
      nodes.flatMap((node) =>
        node.device !== undefined && this.opts.devices.isMismatched(node.device)
          ? [node.device]
          : [],
      ),
    );
    return { nodes, consumers: consumersOf(nodes, this.opts.store), settings, image, mismatched };
  }

  /**
   * Netzwert prüfen, verteilen, Sicherheit und Startphase anwenden. Der Spielraum ohne das Netzladen
   * (`withoutCharge`) gilt nur mit gutem Netzwert nach der Startphase und nie im sicheren Zustand
   */
  private decide(cycle: CycleState, directives: AppliedDirective[]): SafetyResult {
    const consumers = allocationConsumers(cycle, this.opts.states.all(), directives);
    const reading = gridReading(cycle);
    const grid = this.gridWatch.update(reading, cycle.image.ts);
    const started = this.startup.passed(grid.good, cycle.image.ts);
    const value = grid.good && typeof reading?.value === "number" ? reading.value : null;
    const headrooms = cycleHeadrooms(cycle, consumers, grid.good);
    const charge = grid.good && started;
    const withoutCharge = charge ? this.opts.storages.withoutCharge(cycle, headrooms) : undefined;
    const input = (power: number) =>
      allocationInput(cycle, consumers, power, headrooms, withoutCharge);
    return applySafety({
      result: value === null ? null : this.allocate(input(value)),
      ...{ consumers, grid, gridName: this.gridName(cycle), started },
      ...{ headrooms, now: cycle.image.ts },
      holdAfterStaleMs: cycle.settings.holdAfterStale * 1000,
    });
  }

  private allocate(input: AllocInput): AllocResult {
    const result = allocate(input);
    const isOn = (id: string) => this.opts.states.isOn(id);
    const reachable = (id: string) => input.consumers.some((c) => c.id === id && c.reachable);
    return { ...result, decisions: this.opts.manual.revert(result.decisions, isOn, reachable) };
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
    this.opts.storages.forget(cycle.nodes);
    for (const decision of result.decisions) this.applyOne(cycle, decision, result);
    if (result.active || result.safe) this.logLimits(cycle, result.violations);
    this.opts.storages.apply(storages.batteries, cycle.settings.dryRun);
    this.logPause(result.pause);
    if (this.opts.store.settings().dryRun) {
      this.previewConsumers(cycle, result);
      this.opts.storages.previewCommands(cycle, result, storages);
      this.opts.storages.normalizeForDryRun(cycle.nodes);
      return;
    }
    this.opts.storages.cancelNormalize();
    this.opts.preview.reset();
    this.opts.writer.write(result.decisions, cycle.consumers, cycle.image);
    this.opts.storages.write(cycle, result, storages);
  }

  /**
   * Schattenbetrieb: Befehle loggen, die außerhalb gesendet würden. Ohne Verteilung (Halten,
   * Startphase) behalten die Verbraucher ihren Zustand; dann zählen nur geänderte Entscheidungen.
   */
  private previewConsumers(cycle: CycleState, result: SafetyResult): void {
    const decisions = result.active ? result.decisions : result.decisions.filter((d) => d.changed);
    this.opts.preview.consumers(decisions, cycle.consumers, cycle.image);
  }

  private applyOne(cycle: CycleState, decision: Decision, result: SafetyResult): void {
    const id = decision.consumer;
    const state = this.opts.states.get(id);
    if (!state) return;
    const switched = decision.changed && (decision.action === "on") !== state.on;
    if (switched) this.logSwitch(cycle, decision, state, result.available ?? 0);
    this.opts.states.apply(decision, result.timers.get(id), cycle);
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
      consumer && allocationConsumers({ ...cycle, consumers: [consumer] }, this.opts.states.all());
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
  private logLimits(cycle: CycleState, violations: SafetyResult["violations"]): void {
    const { started, ended } = this.limitWatch.update(violations);
    for (const { consumer, node, mode } of started) {
      const report = this.limitReport(cycle, node);
      const fields = {
        ...{ consumer, node, mode },
        ...report?.limit,
        ...report?.load,
        ...report?.detail,
      };
      this.opts.logger.warn("circuit limit exceeded", fields);
    }
    for (const { consumer, node, mode } of ended) {
      const load = this.limitReport(cycle, node)?.load;
      const fields = { ...{ consumer, node, mode }, ...load };
      this.opts.logger.info("circuit limit ok", fields);
    }
  }

  private limitReport(cycle: CycleState, node: string) {
    return limitReport(node, cycle.nodes, cycle.image, this.estimates(cycle));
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
    this.opts.log.add(entry);
    if (this.opts.logger.isDebug) this.cycleLog.write(entry, pause, cycle.image, cycle.nodes);
    else this.cycleLog.reset();
    const limits = result.active ? this.limitLoads(cycle, result.limiting) : [];
    this.lastSummary = { ...base, inputs, decisions, ...strategies, pause, limits };
    this.opts.events.publish(CONTROL_TOPIC, this.lastSummary);
    this.opts.publishConsumers();
  }

  /** Auslastung der Grenzen mit denselben Schätzungen wie in der Verteilung */
  private limitLoads(cycle: CycleState, limiting: readonly string[]): LimitLoad[] {
    return limitLoads(cycle.nodes, cycle.image, limiting, this.estimates(cycle));
  }

  private estimates(cycle: CycleState) {
    return loadEstimates(allocationConsumers(cycle, this.opts.states.all()));
  }
}
