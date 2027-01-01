// Speicher im Zyklus: Modus aus Vorgabe, „Halten, solange läuft“ und „Reserve aus dem Netz halten“
// entscheiden, Mindestabstand, Rückkehr nicht geführter Speicher auf `normal`, Vorschau im
// Schattenbetrieb und `normal` beim Beenden (→ ADR-015, ADR-039). Die Regeln stehen in `battery.ts`,
// `battery-hold.ts` und `battery-reserve.ts`, hier nur ihr Zustand. An einer Grenze endet das Netzladen
// vor den Verbrauchern (`charge-limit.ts`, Zustand in `charge-locks.ts`); Beginn und Ende des Netzladens
// loggt `grid-charge-log.ts`.
import type { Clock } from "@voltgate/sdk";
import { errorMessage, resolveStorageSettings } from "@voltgate/sdk/internal";
import type {
  AppliedDirective,
  BatteryDecision,
  BatteryMode,
  Reason,
  SiteNode,
} from "@voltgate/sdk/schema";
import { within } from "../clock.js";
import { reason } from "./allocator.js";
import type { DeviceManager } from "../devices/device-manager.js";
import type { CoreLogger } from "../logger.js";
import {
  batteryDecisions,
  managedStorages,
  modeLocked,
  normalizeCandidates,
  REFILL_REASON,
  trackDirectives,
  type BatteryInput,
  type LastModeChange,
  type NormalLocked,
} from "./battery.js";
import {
  holdsOf,
  holdStorages,
  trackHolds,
  type Hold,
  type LastRunning,
  type RunStates,
} from "./battery-hold.js";
import { trackRefills, type Refill } from "./battery-reserve.js";
import { headroomsWithoutCharge, startsWithoutRoom, type ChargeStart } from "./charge-limit.js";
import { ChargeLocks, type ChargeLockStart } from "./charge-locks.js";
import { limitReport, type Headrooms } from "./circuits.js";
import type { CycleState, DirectiveSource } from "./cycle.js";
import { GridChargeLog } from "./grid-charge-log.js";
import type { CommandPreview } from "./preview.js";
import { buildImage, readerOf, type ProcessImage } from "./process-image.js";
import type { SafetyResult } from "./safety.js";
import { setMode, type CommandWriter, type NormalizeOptions } from "./write.js";

export interface StorageControlOptions {
  devices: Pick<DeviceManager, "command" | "datapoints">;
  writer: CommandWriter;
  preview: CommandPreview;
  clock: Clock;
  logger: CoreLogger;
  strategies?: DirectiveSource;
}

/** Speicher in einem Zyklus */
export interface CycleStorages {
  batteries: BatteryDecision[];
  /** Speicher mit aktivem Strategie-Ziel, aktivem Halten oder laufendem Nachladen */
  managed: ReadonlySet<string>;
}

export interface StorageInput {
  cycle: CycleState;
  directives: readonly AppliedDirective[];
  result: Pick<SafetyResult, "active" | "normalizeAll" | "violations" | "headrooms">;
  /** Laufzustand der Verbraucher (`ConsumerStates.runs`) */
  runs: RunStates;
}

export class StorageControl {
  /** Entschiedener Speichermodus (im dry-run der Zustand) */
  private readonly batteryModes = new Map<string, BatteryMode>();
  /** Zuletzt gesendeter bzw. im dry-run entschiedener Modus je Speicher (Mindestabstand) */
  private readonly lastModeChange = new Map<string, LastModeChange>();
  /** Zeit der letzten Vorgabe je geführtem Speicher */
  private readonly lastDirective = new Map<string, number>();
  /** Zuletzt laufender Verbraucher aus „Halten, solange läuft“ je Speicher (nur im Speicher) */
  private readonly lastRunning = new Map<string, LastRunning>();
  /** Speicher, die gerade ihre Reserve nachladen (nur im Speicher) */
  private readonly refilling = new Set<string>();
  /** Speicher, die wegen des Nachladens auf `charge` stehen; sein Ende wirkt immer sofort */
  private readonly refillCharge = new Set<string>();
  /** Speicher, deren Haltezeit ohne Vorgabe schon geloggt ist */
  private readonly keptLogged = new Set<string>();
  /** Sperren und Entlastungen zum Netzladen an einer Grenze (nur im Speicher) */
  private readonly chargeLocks = new ChargeLocks();
  private readonly gridCharges: GridChargeLog;
  /** Wechsel in den Schattenbetrieb: alle Speicher einmal auf `normal` */
  private pendingNormalize = false;

  constructor(private readonly opts: StorageControlOptions) {
    this.gridCharges = new GridChargeLog(opts.logger);
  }

  /**
   * Netzladen beobachten, an einer überschrittenen Grenze sperren und den Spielraum ohne das Netzladen
   * liefern (`undefined`, wenn keines läuft); nur mit gutem Netzwert nach der Startphase
   */
  withoutCharge({ nodes, image }: CycleState, headrooms: Headrooms): Headrooms | undefined {
    this.logLimited(this.chargeLocks.update(nodes, image), nodes, image);
    const shifts = this.chargeLocks.shifts(image);
    if (shifts.size === 0) return undefined;
    return headroomsWithoutCharge(headrooms, shifts, nodes, image);
  }

  /** Vorgaben, Halten und Nachladen zählen in jedem Zyklus, entschieden wird nur, wenn die Verteilung gilt */
  decide({ cycle, directives, result, runs }: StorageInput): CycleStorages {
    const { nodes, image } = cycle;
    const targeted = this.targetedStorages(cycle, directives);
    const holds = this.storageHolds(cycle, runs);
    const refills = trackRefills(this.refilling, nodes, image, holds);
    const managed = managedStorages(targeted, holds, refills);
    if (!result.active || result.normalizeAll)
      return { batteries: [], managed: this.withoutEndedRefills(managed, refills) };
    this.logLimited(this.chargeLocks.yieldTo(result.violations, nodes, image), nodes, image);
    const wishes = { ...{ directives, targeted, holds, refills }, ...this.batteryState(cycle) };
    return { batteries: this.withinLimits(wishes, result.headrooms), managed };
  }

  /** Abbild und Zustand für `batteryDecisions` */
  private batteryState({ nodes, image, settings }: CycleState) {
    return {
      ...{ nodes, image, dryRun: settings.dryRun, refillCharge: this.refillCharge },
      ...{ virtual: this.batteryModes, lastDirective: this.lastDirective },
      lastChange: this.lastModeChange,
    };
  }

  /**
   * Modi mit den geltenden Sperren; wer danach mit dem Netzladen beginnen will, braucht unter jeder
   * Grenze Platz (Spielraum nach der Verteilung). Ohne Platz zählt sein `charge` ebenfalls wie `normal`
   */
  private withinLimits(
    input: Omit<BatteryInput, "chargeBlocks">,
    left: Headrooms = new Map(),
  ): BatteryDecision[] {
    const { nodes, image } = input;
    const locked = this.chargeLocks.reasons(nodes, image.ts);
    const decisions = batteryDecisions({ ...input, chargeBlocks: locked });
    const full = startsWithoutRoom(this.chargeStarts(decisions, nodes), left, nodes, image);
    if (full.size === 0) return decisions;
    const noRoom = [...full].map(([id, node]): [string, Reason] => [id, noRoomReason(node, nodes)]);
    return batteryDecisions({ ...input, chargeBlocks: new Map([...locked, ...noRoom]) });
  }

  /** Beginn des Netzladens mit der Ladeleistung aus dem Feld bzw. der höchsten gemessenen */
  private chargeStarts(
    decisions: readonly BatteryDecision[],
    nodes: readonly SiteNode[],
  ): ChargeStart[] {
    const starting = decisions.filter(({ mode, changed }) => changed && mode === "charge");
    return starting.map(({ storage: id }) => {
      const settings = nodes.find((node) => node.id === id)?.settings ?? {};
      const { chargePower } = resolveStorageSettings(settings);
      return { id, powerW: Math.max(chargePower, this.chargeLocks.peakOf(id)) };
    });
  }

  /** Beginn einer Sperre mit Grenze, Last und Annahme zu den Phasen loggen */
  private logLimited(
    starts: readonly ChargeLockStart[],
    nodes: readonly SiteNode[],
    image: ProcessImage,
  ): void {
    for (const start of starts) {
      const report = limitReport(start.node, nodes, image);
      const fields = { ...start, ...report?.limit, ...report?.load, ...report?.detail };
      this.opts.logger.warn("grid charging limited", fields);
    }
  }

  /** Beginn und Ende des Netzladens loggen, nach dem Senden der Modi */
  logGridCharges(cycle: CycleState, storages: CycleStorages, pause: Reason | null): void {
    const { nodes, image } = cycle;
    const lastSent = this.lastModeChange;
    this.gridCharges.update({ nodes, image, batteries: storages.batteries, pause, lastSent });
  }

  /** Beenden: offenes Netzladen mit Energie ins Log */
  finishGridCharges(cause: string): void {
    this.gridCharges.finish(cause);
  }

  /** Mindestabstand, Nachladen und Sperren entfernter Speicher vergessen */
  forget(nodes: readonly SiteNode[]): void {
    const known = new Set(nodes.map((node) => node.id));
    for (const id of [...this.lastModeChange.keys()])
      if (!known.has(id)) this.lastModeChange.delete(id);
    for (const id of [...this.refillCharge]) if (!known.has(id)) this.refillCharge.delete(id);
    this.chargeLocks.forget(known);
  }

  /** Wechsel des Speichermodus loggen und merken; im dry-run beginnt damit der Mindestabstand */
  apply(batteries: readonly BatteryDecision[], dryRun: boolean): void {
    for (const { storage, mode, changed, reason } of batteries) {
      if (changed && dryRun) this.noteMode(storage, mode);
      if (changed)
        this.opts.logger.info("battery mode", { storage, mode, reason: reason.key, dryRun });
      this.logKept(storage, mode, reason);
      this.noteRefill(storage, mode, reason);
      this.batteryModes.set(storage, mode);
    }
  }

  /** Geänderte Modi senden, dann nicht geführte Speicher auf `normal` */
  write(cycle: CycleState, result: SafetyResult, storages: CycleStorages): void {
    for (const sent of this.opts.writer.writeBatteries(storages.batteries, cycle.nodes))
      this.noteMode(sent.storage, sent.mode);
    this.normalizeBatteries(cycle, result, storages.managed);
  }

  /** Schattenbetrieb: Befehle an die Speicher loggen, die außerhalb gesendet würden */
  previewCommands(cycle: CycleState, result: SafetyResult, storages: CycleStorages): void {
    this.opts.preview.batteries(storages.batteries, cycle.nodes, cycle.image);
    this.previewNormalize(cycle, result.normalizeAll ? null : storages.managed);
  }

  /** Wechsel in den Schattenbetrieb: im nächsten Zyklus alle Speicher auf `normal` */
  requestNormalize(): void {
    this.pendingNormalize = true;
  }

  cancelNormalize(): void {
    this.pendingNormalize = false;
  }

  /** Nach dem Wechsel in den Schattenbetrieb einmal alle Speicher auf `normal` (frisches Abbild) */
  normalizeForDryRun(nodes: readonly SiteNode[]): void {
    if (!this.pendingNormalize) return;
    const image = this.freshImage(nodes);
    this.pendingNormalize = this.sendNormal(nodes, image, { cause: "dryRun", force: true });
  }

  /** Beenden: alle Speicher mit Modus ≠ `normal` auf `normal`; Fehler und Timeout nur loggen */
  async shutdown(nodes: readonly SiteNode[], timeoutMs: number): Promise<void> {
    const { clock, logger } = this.opts;
    const candidates = normalizeCandidates(nodes, this.freshImage(nodes));
    logger.info("control shutdown", { batteries: candidates.length });
    const sent = candidates.map((node) => this.shutdownBattery(node.id, node.device));
    if (!(await within(clock, Promise.allSettled(sent), timeoutMs)))
      logger.warn("control shutdown unconfirmed", { error: "timeout" });
  }

  private async shutdownBattery(node: string, device: string): Promise<void> {
    try {
      await this.opts.devices.command(device, setMode("normal"), { source: "shutdown" });
    } catch (err) {
      this.opts.logger.warn("control shutdown unconfirmed", { node, error: errorMessage(err) });
    }
  }

  /** Speicher mit aktiver Strategie; pflegt die Zeit der letzten Vorgabe */
  private targetedStorages(
    cycle: CycleState,
    directives: readonly AppliedDirective[],
  ): Set<string> {
    const targeted = this.opts.strategies?.storageTargets(cycle.nodes) ?? new Set<string>();
    trackDirectives(this.lastDirective, targeted, directives, cycle.image.ts);
    return targeted;
  }

  /**
   * Halten je Speicher mit Liste aus dem Laufzustand der Verbraucher; auch abgelaufenes, damit der
   * Speicher geführt bleibt und der Grund im Entscheidungs-Log steht
   */
  private storageHolds({ nodes, image }: CycleState, runs: RunStates): Map<string, Hold> {
    const storages = holdStorages(nodes);
    trackHolds(this.lastRunning, storages, runs, image.ts);
    return holdsOf(storages, this.lastRunning, runs, image.ts);
  }

  /**
   * Gilt die Verteilung nicht, bleibt ein geführter Speicher in seinem Modus. Ein `charge` aus dem
   * Nachladen endet trotzdem mit ihm: Der Speicher gilt dann als nicht geführt und geht auf `normal`
   */
  private withoutEndedRefills(
    managed: ReadonlySet<string>,
    refills: ReadonlyMap<string, Refill>,
  ): Set<string> {
    const ended = (id: string) => this.refillCharge.has(id) && !refills.has(id);
    return new Set([...managed].filter((id) => !ended(id)));
  }

  /** Merkt sich, ob `charge` aus dem Nachladen stammt */
  private noteRefill(storage: string, mode: BatteryMode, reason: Reason): void {
    if (mode === "charge" && reason.key === REFILL_REASON) this.refillCharge.add(storage);
    else this.refillCharge.delete(storage);
  }

  /** Haltezeit ohne Vorgabe einmal je Beginn loggen */
  private logKept(storage: string, mode: BatteryMode, reason: Reason): void {
    if (reason.key !== "core.reason.batteryDirectiveMissing") {
      this.keptLogged.delete(storage);
      return;
    }
    if (this.keptLogged.has(storage)) return;
    this.keptLogged.add(storage);
    this.opts.logger.info("battery mode kept", { storage, mode, ...reason.params });
  }

  /**
   * Schattenbetrieb: Rückkehr auf `normal` loggen und im simulierten Modus nachführen; `managed` =
   * `null` für alle Speicher (sicherer Zustand, ohne Netzanschluss) ohne Mindestabstand
   */
  private previewNormalize({ nodes, image }: CycleState, managed: ReadonlySet<string> | null) {
    const only = unmanagedOf(nodes, managed ?? new Set());
    const locked: NormalLocked | undefined = managed
      ? (id, mode) => this.normalLocked(id, this.batteryModes.get(id) ?? mode, image.ts)
      : undefined;
    const logged = this.opts.preview.normalize(nodes, image, only, locked);
    for (const id of only) if (!locked?.(id, undefined)) this.batteryModes.set(id, "normal");
    for (const id of logged) this.noteMode(id, "normal");
  }

  /** Nicht geführte Speicher auf `normal`; im sicheren Zustand und ohne Netzanschluss alle */
  private normalizeBatteries(
    { nodes, image }: CycleState,
    result: SafetyResult,
    managed: ReadonlySet<string>,
  ): void {
    if (result.normalizeAll) {
      this.sendNormal(nodes, image, { cause: result.safe ? "safe" : "noGrid" });
      return;
    }
    const locked: NormalLocked = (id, mode) => this.normalLocked(id, mode, image.ts);
    const only = unmanagedOf(nodes, managed);
    this.sendNormal(nodes, image, { only, cause: "untargeted", locked });
  }

  /** Sendet `normal`; liefert, ob noch Speicher auf einen offenen Befehl warten */
  private sendNormal(
    nodes: readonly SiteNode[],
    image: ProcessImage,
    options: NormalizeOptions,
  ): boolean {
    const { sent, waiting } = this.opts.writer.normalizeBatteries(nodes, image, options);
    for (const id of sent) this.noteMode(id, "normal");
    return waiting.length > 0;
  }

  private normalLocked(storage: string, current: unknown, now: number): boolean {
    return modeLocked(current, "normal", this.lastModeChange.get(storage), now);
  }

  /** Beginn des Mindestabstands; gilt nur im Speicher des Core */
  private noteMode(storage: string, mode: BatteryMode): void {
    this.lastModeChange.set(storage, { mode, at: this.opts.clock.now() });
  }

  private freshImage(nodes: readonly SiteNode[]): ProcessImage {
    return buildImage(nodes, readerOf(this.opts.devices), this.opts.clock.now());
  }
}

/** „Kein Netzladen: An … ist nicht genug Platz“ */
function noRoomReason(node: string, nodes: readonly SiteNode[]): Reason {
  const circuit = nodes.find((each) => each.id === node)?.name ?? node;
  return reason("batteryChargeNoRoom", { circuit });
}

/** Speicher ohne aktive Strategie, ohne aktives Halten und ohne laufendes Nachladen */
function unmanagedOf(nodes: readonly SiteNode[], managed: ReadonlySet<string>): Set<string> {
  return new Set(
    nodes.filter((n) => n.type === "storage" && !managed.has(n.id)).map((node) => node.id),
  );
}
