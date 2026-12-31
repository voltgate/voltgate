// Speicher im Zyklus: Modus aus Vorgabe, „Halten, solange läuft“ und „Reserve aus dem Netz halten“
// entscheiden, Mindestabstand, Rückkehr nicht geführter Speicher auf `normal`, Vorschau im
// Schattenbetrieb und `normal` beim Beenden (→ ADR-015, ADR-039). Die Regeln stehen in `battery.ts`,
// `battery-hold.ts` und `battery-reserve.ts`, hier nur ihr Zustand.
import type { Clock } from "@voltgate/sdk";
import { errorMessage } from "@voltgate/sdk/internal";
import type {
  AppliedDirective,
  BatteryDecision,
  BatteryMode,
  Reason,
  SiteNode,
} from "@voltgate/sdk/schema";
import { within } from "../clock.js";
import type { DeviceManager } from "../devices/device-manager.js";
import type { CoreLogger } from "../logger.js";
import {
  batteryDecisions,
  managedStorages,
  modeLocked,
  normalizeCandidates,
  REFILL_REASON,
  trackDirectives,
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
import type { CycleState, DirectiveSource } from "./cycle.js";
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
  result: Pick<SafetyResult, "active" | "normalizeAll">;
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
  /** Wechsel in den Schattenbetrieb: alle Speicher einmal auf `normal` */
  private pendingNormalize = false;

  constructor(private readonly opts: StorageControlOptions) {}

  /** Vorgaben, Halten und Nachladen zählen in jedem Zyklus, entschieden wird nur, wenn die Verteilung gilt */
  decide({ cycle, directives, result, runs }: StorageInput): CycleStorages {
    const { nodes, image, settings } = cycle;
    const targeted = this.targetedStorages(cycle, directives);
    const holds = this.storageHolds(cycle, runs);
    const refills = trackRefills(this.refilling, nodes, image, holds);
    const managed = managedStorages(targeted, holds, refills);
    if (!result.active || result.normalizeAll)
      return { batteries: [], managed: this.withoutEndedRefills(managed, refills) };
    const batteries = batteryDecisions({
      ...{ nodes, image, directives, targeted, holds, dryRun: settings.dryRun },
      ...{ refills, refillCharge: this.refillCharge },
      ...{ virtual: this.batteryModes, lastDirective: this.lastDirective },
      lastChange: this.lastModeChange,
    });
    return { batteries, managed };
  }

  /** Mindestabstand und Nachladen entfernter Speicher vergessen */
  forget(nodes: readonly SiteNode[]): void {
    const known = new Set(nodes.map((node) => node.id));
    for (const id of [...this.lastModeChange.keys()])
      if (!known.has(id)) this.lastModeChange.delete(id);
    for (const id of [...this.refillCharge]) if (!known.has(id)) this.refillCharge.delete(id);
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

/** Speicher ohne aktive Strategie, ohne aktives Halten und ohne laufendes Nachladen */
function unmanagedOf(nodes: readonly SiteNode[], managed: ReadonlySet<string>): Set<string> {
  return new Set(
    nodes.filter((n) => n.type === "storage" && !managed.has(n.id)).map((node) => node.id),
  );
}
