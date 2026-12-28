// Schreiben: Befehle nur bei Änderung und nicht, solange für den Verbraucher noch einer läuft.
// Die Befehle laufen im Hintergrund (Bestätigung bis 15 s), der Zyklus wartet nicht darauf.
// Nach einem gesetzten Modus oder einer Handschaltung werden gegenläufige Entscheidungen 2 s lang
// verworfen (Vorbild `HOLD_AFTER_MODE_MS`). Speicher gehen über `normalizeBatteries` auf `normal`;
// nach einem Fehler folgt der nächste Versuch frühestens nach `NORMALIZE_RETRY_MS`.
// Phasenwechsel der Wallbox nur stromlos: pausieren, warten bis gültige Werte von nach der Pause
// zeigen, dass kein Strom mehr fließt (höchstens `PHASE_IDLE_TIMEOUT_MS`, sonst Abbruch), umschalten, `PHASE_SETTLE_MS` warten. Strom und Freigabe
// setzt erst ein folgender Zyklus. Jeden Befehl loggt `DeviceManager.command` (gesendet, bestätigt,
// fehlgeschlagen); ein fehlgeschlagener Befehl beendet hier nur den Ablauf (→ ADR-038).
import type { Clock } from "@voltgate/sdk";
import { errorMessage, realFloor } from "@voltgate/sdk/internal";
import type {
  BatteryDecision,
  BatteryMode,
  CommandBody,
  Decision,
  SiteNode,
} from "@voltgate/sdk/schema";
import { isIdleCharger, type ReadEntries } from "../devices/commands.js";
import type { CoreLogger } from "../logger.js";
import { normalizeCandidates, type NormalLocked } from "./battery.js";
import type { ControlConsumer } from "./consumers.js";
import { readingOf, type ProcessImage } from "./process-image.js";

export type ExecuteCommand = (device: string, body: CommandBody) => Promise<unknown>;

/** Sperre gegenläufiger Entscheidungen nach Modus oder Handschaltung */
export const HOLD_AFTER_MODE_MS = 2000;
/** Abstand zwischen zwei Versuchen, einen Speicher auf `normal` zu setzen, nach einem Fehler */
export const NORMALIZE_RETRY_MS = 60_000;
/** So lange wartet ein Phasenwechsel höchstens, bis die Wallbox stromlos ist */
export const PHASE_IDLE_TIMEOUT_MS = 30_000;
/** Pause nach `setPhases`, bevor ein Zyklus die Wallbox wieder freigibt */
export const PHASE_SETTLE_MS = 10_000;
/** Nach einem abgebrochenen Phasenwechsel bleiben die Phasen so lange gesperrt */
export const PHASE_BLOCK_MS = 5 * 60_000;
/** Abstand der Prüfungen beim Warten auf stromlos */
const IDLE_POLL_MS = 1000;

type Action = Decision["action"];

/** Schritt eines Ablaufs: Befehl, Warten auf eine stromlose Wallbox oder feste Pause */
export type Step =
  { command: CommandBody } | { waitIdle: { timeoutMs: number } } | { delay: { ms: number } };

export interface WriterDeps {
  clock: Clock;
  /** Werte einer Capability eines Geräts mit Qualität und Zeitstempel */
  entries: ReadEntries;
  /** Die Wallbox wurde nicht stromlos; der Phasenwechsel ist abgebrochen */
  onPhaseAbort: (consumer: string) => void;
}

export interface NormalizeOptions {
  /** Nur diese Speicher (ohne Angabe alle) */
  only?: ReadonlySet<string>;
  /** Anlass fürs Log (`untargeted`, `safe`, `noGrid`, `dryRun`) */
  cause: string;
  /** Ohne Wartezeit nach einem Fehler (einmaliger Wechsel in den Schattenbetrieb) */
  force?: boolean;
  /** Mindestabstand des Speichermodus; nur für die Rückkehr nicht geführter Speicher */
  locked?: NormalLocked;
}

/** Speicher, die `normal` bekommen haben bzw. wegen eines offenen Befehls warten */
export interface NormalizeResult {
  sent: string[];
  waiting: string[];
}

export class CommandWriter {
  private readonly pending = new Set<string>();
  private readonly running = new Set<Promise<void>>();
  private readonly holds = new Map<string, { action: Action; until: number }>();
  /** Zeit des letzten fehlgeschlagenen Versuchs je Speicher */
  private readonly normalizeFailed = new Map<string, number>();

  constructor(
    private readonly execute: ExecuteCommand,
    private readonly logger: CoreLogger,
    private readonly deps: WriterDeps,
  ) {}

  /** Bis `until` keine Entscheidung gegen `action` für den Verbraucher */
  hold(consumer: string, action: Action, until: number): void {
    this.holds.set(consumer, { action, until });
  }

  /** Sendet die nötigen Befehle; liefert die Anzahl der gestarteten Abläufe */
  write(
    decisions: readonly Decision[],
    consumers: readonly ControlConsumer[],
    image: ProcessImage,
  ): number {
    let started = 0;
    for (const decision of decisions) {
      const consumer = consumers.find((each) => each.node.id === decision.consumer);
      const device = consumer?.node.device;
      if (!consumer || !device || !this.writable(decision, image.ts)) continue;
      const steps = stepsFor(decision, consumer, image);
      if (steps.length === 0) continue;
      this.dispatch(consumer.node.id, device, steps);
      started++;
    }
    return started;
  }

  /** Speichermodus nach den Entscheidungen (nur bei Änderung); liefert die gesendeten */
  writeBatteries(
    decisions: readonly BatteryDecision[],
    nodes: readonly SiteNode[],
  ): BatteryDecision[] {
    const sent: BatteryDecision[] = [];
    for (const decision of decisions) {
      const device = nodes.find((node) => node.id === decision.storage)?.device;
      if (!decision.changed || !device || this.pending.has(decision.storage)) continue;
      this.dispatch(decision.storage, device, [{ command: setMode(decision.mode) }]);
      sent.push(decision);
    }
    return sent;
  }

  /** Speicher mit `battery.control@1` und gemeldetem Modus ≠ `normal` zurück auf `normal` */
  normalizeBatteries(
    nodes: readonly SiteNode[],
    image: ProcessImage,
    options: NormalizeOptions,
  ): NormalizeResult {
    const result: NormalizeResult = { sent: [], waiting: [] };
    for (const node of normalizeCandidates(nodes, image, options.only, options.locked)) {
      if (this.pending.has(node.id)) result.waiting.push(node.id);
      else if (options.force || this.retryDue(node.id, image.ts)) {
        this.normalize(node, image, options);
        result.sent.push(node.id);
      }
    }
    return result;
  }

  isPending(consumer: string): boolean {
    return this.pending.has(consumer);
  }

  /** Wartet, bis alle laufenden Abläufe fertig sind */
  async idle(): Promise<void> {
    await Promise.allSettled([...this.running]);
  }

  private retryDue(storage: string, now: number): boolean {
    const failed = this.normalizeFailed.get(storage);
    return failed === undefined || now - failed >= NORMALIZE_RETRY_MS;
  }

  private normalize(
    node: SiteNode & { device: string },
    image: ProcessImage,
    options: NormalizeOptions,
  ) {
    const from = readingOf(image, node.id, "battery.control@1", "mode")?.value;
    this.logger.warn("battery set to normal", {
      ...{ node: node.id, from: JSON.stringify(from), cause: options.cause },
    });
    this.normalizeFailed.set(node.id, image.ts);
    this.dispatch(node.id, node.device, [{ command: setMode("normal") }], () =>
      this.normalizeFailed.delete(node.id),
    );
  }

  /** Gegenläufige Entscheidung nach Modus oder Handschaltung noch gesperrt (ohne Log) */
  isHeld(consumer: string, action: Action, now: number): boolean {
    const hold = this.holds.get(consumer);
    return hold !== undefined && now < hold.until && hold.action !== action;
  }

  private writable(decision: Decision, now: number): boolean {
    if (!decision.changed || this.pending.has(decision.consumer)) return false;
    if (!this.isHeld(decision.consumer, decision.action, now)) return true;
    this.logger.info("decision held back", {
      consumer: decision.consumer,
      action: decision.action,
    });
    return false;
  }

  /**
   * Startet einen Ablauf; `onSuccess` nur, wenn alle Schritte durchliefen. Fehlergrenze für alles
   * außer den Befehlen selbst (die loggt `DeviceManager.command`); der nächste Zyklus entscheidet neu.
   */
  private dispatch(consumer: string, device: string, steps: Step[], onSuccess?: () => void): void {
    this.pending.add(consumer);
    const flow = this.run(consumer, device, steps)
      .then((done) => void (done && onSuccess?.()))
      .catch((err: unknown) => {
        this.logger.warn("command flow failed", { consumer, device, error: errorMessage(err) });
      })
      .finally(() => {
        this.pending.delete(consumer);
        this.running.delete(flow);
      });
    this.running.add(flow);
  }

  /**
   * Schritte nacheinander; `false`, wenn ein Befehl fehlschlägt oder die Wallbox nicht stromlos
   * wird (die übrigen Schritte entfallen). Werte von vor dem letzten Befehl zählen fürs Warten nicht.
   */
  private async run(consumer: string, device: string, steps: Step[]): Promise<boolean> {
    let commandedAt: number | undefined;
    for (const step of steps) {
      if ("command" in step) {
        commandedAt = this.deps.clock.now();
        if (!(await this.tryExecute(device, step.command))) return false;
      } else if ("delay" in step) await this.sleep(step.delay.ms);
      else if (!(await this.waitIdle(device, step.waitIdle.timeoutMs, commandedAt))) {
        this.logger.warn("phase switch aborted", { consumer, device, reason: "not idle" });
        this.deps.onPhaseAbort(consumer);
        return false;
      }
    }
    return true;
  }

  /** Erwarteter Abbruch: Den Fehler hat `DeviceManager.command` schon geloggt */
  private async tryExecute(device: string, command: CommandBody): Promise<boolean> {
    try {
      await this.execute(device, command);
      return true;
    } catch {
      return false;
    }
  }

  /** Prüft jede Sekunde, ob die Wallbox stromlos ist; `false` nach Ablauf der Zeit */
  private async waitIdle(device: string, timeoutMs: number, since?: number): Promise<boolean> {
    const { clock, entries } = this.deps;
    const deadline = clock.now() + realFloor(clock, timeoutMs);
    while (!isIdleCharger(entries, device, since)) {
      if (clock.now() >= deadline) return false;
      await this.sleep(IDLE_POLL_MS);
    }
    return true;
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => this.deps.clock.setTimeout(resolve, ms));
  }
}

/** Schritte für eine Entscheidung */
export function stepsFor(
  decision: Decision,
  consumer: ControlConsumer,
  image: ProcessImage,
): Step[] {
  const on = decision.action === "on";
  if (consumer.kind === "switch")
    return [{ command: { capability: "switch@1", name: "set", args: { on } } }];
  return consumer.kind === "charger" ? chargerSteps(decision, consumer, image) : [];
}

const enable = (enabled: boolean): CommandBody => ({
  capability: "charger@1",
  name: "enable",
  args: { enabled },
});

/**
 * Wallbox: Ein Phasenwechsel pausiert (falls freigegeben), wartet auf stromlos, schaltet um und
 * wartet `PHASE_SETTLE_MS`; Strom und Freigabe folgen im nächsten Zyklus. Sonst Strom und Freigabe.
 */
function chargerSteps(decision: Decision, consumer: ControlConsumer, image: ProcessImage): Step[] {
  const read = (capability: string, key: string) =>
    readingOf(image, consumer.node.id, capability, key)?.value;
  const enabled = read("charger@1", "enabled") === true;
  const { phases } = decision;
  if (phases !== undefined && read("charger.phases@1", "phases") !== phases) {
    return phaseSteps(phases, enabled);
  }
  const on = decision.action === "on";
  const commands: CommandBody[] = [];
  if (on && decision.value !== undefined && read("charger@1", "current") !== decision.value) {
    commands.push({
      capability: "charger@1",
      name: "setCurrent",
      args: { current: decision.value },
    });
  }
  if (on !== enabled) commands.push(enable(on));
  return commands.map((command) => ({ command }));
}

function phaseSteps(phases: number, enabled: boolean): Step[] {
  return [
    ...(enabled ? [{ command: enable(false) }] : []),
    { waitIdle: { timeoutMs: PHASE_IDLE_TIMEOUT_MS } },
    { command: setPhases(phases) },
    { delay: { ms: PHASE_SETTLE_MS } },
  ];
}

/** Speichermodus setzen (Regelung und Vorschau im Schattenbetrieb) */
export const setMode = (mode: BatteryMode): CommandBody => ({
  capability: "battery.control@1",
  name: "setMode",
  args: { mode },
});

const setPhases = (phases: number): CommandBody => ({
  capability: "charger.phases@1",
  name: "setPhases",
  args: { phases },
});
