// Schreiben: Befehle nur bei Änderung und nicht, solange für den Verbraucher noch einer läuft.
// Die Befehle laufen im Hintergrund (Bestätigung bis 15 s), der Zyklus wartet nicht darauf.
// Nach einem gesetzten Modus oder einer Handschaltung werden gegenläufige Entscheidungen 2 s lang
// verworfen (Vorbild `HOLD_AFTER_MODE_MS`).
import type {
  BatteryDecision,
  BatteryMode,
  CommandBody,
  Decision,
  SiteNode,
} from "@voltgate/sdk/schema";
import type { CoreLogger } from "../logger.js";
import type { ControlConsumer } from "./consumers.js";
import { readingOf, type ProcessImage } from "./process-image.js";

export type ExecuteCommand = (device: string, body: CommandBody) => Promise<unknown>;

/** Sperre gegenläufiger Entscheidungen nach Modus oder Handschaltung */
export const HOLD_AFTER_MODE_MS = 2000;

type Action = Decision["action"];

export class CommandWriter {
  private readonly pending = new Set<string>();
  private readonly holds = new Map<string, { action: Action; until: number }>();

  constructor(
    private readonly execute: ExecuteCommand,
    private readonly logger: CoreLogger,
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
      const commands = commandsFor(decision, consumer, image);
      if (commands.length === 0) continue;
      this.dispatch(consumer.node.id, device, commands);
      started++;
    }
    return started;
  }

  /** Speichermodus nach den Vorgaben der Strategien (nur bei Änderung) */
  writeBatteries(decisions: readonly BatteryDecision[], nodes: readonly SiteNode[]): void {
    for (const decision of decisions) {
      const device = nodes.find((node) => node.id === decision.storage)?.device;
      if (!decision.changed || !device || this.pending.has(decision.storage)) continue;
      this.dispatch(decision.storage, device, [setMode(decision.mode)]);
    }
  }

  /** Sicherer Zustand: Speicher mit `battery.control@1` zurück auf `normal` */
  normalizeBatteries(nodes: readonly SiteNode[], image: ProcessImage): void {
    for (const node of nodes) {
      const mode = readingOf(image, node.id, "battery.control@1", "mode")?.value;
      if (node.type !== "storage" || !node.device || mode === undefined || mode === "normal")
        continue;
      if (this.pending.has(node.id)) continue;
      this.logger.warn("battery set to normal", { node: node.id, from: JSON.stringify(mode) });
      this.dispatch(node.id, node.device, [setMode("normal")]);
    }
  }

  isPending(consumer: string): boolean {
    return this.pending.has(consumer);
  }

  private writable(decision: Decision, now: number): boolean {
    if (!decision.changed || this.pending.has(decision.consumer)) return false;
    const hold = this.holds.get(decision.consumer);
    if (!hold || now >= hold.until) return true;
    if (hold.action === decision.action) return true;
    this.logger.info("decision held back", {
      consumer: decision.consumer,
      action: decision.action,
    });
    return false;
  }

  /** Fehlergrenze der Befehle: Warnung ins Log, der nächste Zyklus entscheidet neu */
  private dispatch(consumer: string, device: string, commands: CommandBody[]): void {
    this.pending.add(consumer);
    void this.run(device, commands)
      .catch((err: unknown) => {
        const message = err instanceof Error ? err.message : String(err);
        this.logger.warn("command failed", { consumer, device, error: message });
      })
      .finally(() => this.pending.delete(consumer));
  }

  private async run(device: string, commands: CommandBody[]): Promise<void> {
    for (const command of commands) await this.execute(device, command);
  }
}

/** Befehle für eine Entscheidung */
export function commandsFor(
  decision: Decision,
  consumer: ControlConsumer,
  image: ProcessImage,
): CommandBody[] {
  const on = decision.action === "on";
  if (consumer.kind === "switch") return [{ capability: "switch@1", name: "set", args: { on } }];
  return consumer.kind === "charger" ? chargerCommands(decision, consumer, image) : [];
}

const enable = (enabled: boolean): CommandBody => ({
  capability: "charger@1",
  name: "enable",
  args: { enabled },
});

/**
 * Wallbox: bei einem Phasenwechsel erst pausieren, dann `setPhases` (mit Bestätigung); danach der
 * Strom und die Freigabe
 */
function chargerCommands(decision: Decision, consumer: ControlConsumer, image: ProcessImage) {
  const read = (capability: string, key: string) =>
    readingOf(image, consumer.node.id, capability, key)?.value;
  const on = decision.action === "on";
  const enabled = read("charger@1", "enabled") === true;
  const { phases, value } = decision;
  const switching = phases !== undefined && read("charger.phases@1", "phases") !== phases;
  const paused = switching && enabled;
  const commands: CommandBody[] = paused ? [enable(false)] : [];
  if (switching) commands.push(setPhases(phases));
  if (on && value !== undefined && read("charger@1", "current") !== value) {
    commands.push({ capability: "charger@1", name: "setCurrent", args: { current: value } });
  }
  if (on ? paused || !enabled : enabled && !paused) commands.push(enable(on));
  return commands;
}

const setMode = (mode: BatteryMode): CommandBody => ({
  capability: "battery.control@1",
  name: "setMode",
  args: { mode },
});

const setPhases = (phases: number): CommandBody => ({
  capability: "charger.phases@1",
  name: "setPhases",
  args: { phases },
});
