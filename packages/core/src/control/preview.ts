// Vorschau im Schattenbetrieb (→ ADR-038): dieselben Befehle wie außerhalb, nur geloggt statt
// gesendet. Grundlage ist der gemeldete Gerätezustand, nicht der simulierte der Regelung (der folgt
// im Schattenbetrieb den Entscheidungen). Eine Zeile `command skipped` entsteht nur, wenn sich die
// Befehlsfolge eines Geräts gegenüber dem letzten Zyklus ändert; eine leere Folge setzt das zurück.
import type { LogFields } from "@voltgate/sdk";
import type { BatteryDecision, CommandBody, Decision, SiteNode } from "@voltgate/sdk/schema";
import { commandFields } from "../devices/command-log.js";
import type { CoreLogger } from "../logger.js";
import { normalizeCandidates, type NormalLocked } from "./battery.js";
import type { ControlConsumer } from "./consumers.js";
import { observationOf } from "./cycle.js";
import { readingOf, type ProcessImage } from "./process-image.js";
import { setMode, stepsFor } from "./write.js";

/** Sperre nach Modus oder Handschaltung (`CommandWriter.isHeld`) */
export type HeldCheck = (consumer: string, action: Decision["action"], now: number) => boolean;

export class CommandPreview {
  /** Zuletzt geloggte Befehlsfolge je Gerät (Knoten) */
  private readonly logged = new Map<string, string>();

  constructor(
    private readonly logger: CoreLogger,
    private readonly isHeld: HeldCheck,
  ) {}

  /** Schalter und Wallboxen: Ziel der Entscheidung gegen den gemeldeten Zustand */
  consumers(
    decisions: readonly Decision[],
    consumers: readonly ControlConsumer[],
    image: ProcessImage,
  ): void {
    for (const decision of decisions) {
      const consumer = consumers.find((each) => each.node.id === decision.consumer);
      const device = consumer?.node.device;
      if (!consumer || !device || this.isHeld(decision.consumer, decision.action, image.ts))
        continue;
      const commands = consumerCommands(decision, consumer, image);
      this.report(decision.consumer, { consumer: decision.consumer, device }, commands);
    }
  }

  /** Geführte Speicher: Modus der Vorgabe gegen den gemeldeten Modus */
  batteries(
    decisions: readonly BatteryDecision[],
    nodes: readonly SiteNode[],
    image: ProcessImage,
  ): void {
    for (const decision of decisions) {
      const device = nodes.find((node) => node.id === decision.storage)?.device;
      if (!device) continue;
      const reported = readingOf(image, decision.storage, "battery.control@1", "mode")?.value;
      const commands = reported === decision.mode ? [] : [setMode(decision.mode)];
      this.report(decision.storage, { storage: decision.storage, device }, commands);
    }
  }

  /**
   * Nicht geführte Speicher (`only`, ohne Angabe alle) mit gemeldetem Modus ≠ `normal`. Speicher im
   * Mindestabstand (`locked`) bleiben außen vor und behalten ihre letzte Folge. Liefert die Speicher,
   * für die `normal` neu geloggt wurde.
   */
  normalize(
    nodes: readonly SiteNode[],
    image: ProcessImage,
    only?: ReadonlySet<string>,
    locked?: NormalLocked,
  ): string[] {
    const candidates = new Set(normalizeCandidates(nodes, image, only).map((node) => node.id));
    const logged: string[] = [];
    for (const node of nodes) {
      if (node.type !== "storage" || !node.device || (only && !only.has(node.id))) continue;
      const mode = readingOf(image, node.id, "battery.control@1", "mode")?.value;
      if (locked?.(node.id, mode)) continue;
      const commands = candidates.has(node.id) ? [setMode("normal")] : [];
      const context = { storage: node.id, device: node.device };
      if (this.report(node.id, context, commands)) logged.push(node.id);
    }
    return logged;
  }

  /** Außerhalb des Schattenbetriebs: alles vergessen */
  reset(): void {
    this.logged.clear();
  }

  /** `true`, wenn die Folge neu ist und geloggt wurde */
  private report(node: string, context: LogFields, commands: readonly CommandBody[]): boolean {
    if (commands.length === 0) {
      this.logged.delete(node);
      return false;
    }
    const key = JSON.stringify(commands);
    if (this.logged.get(node) === key) return false;
    this.logged.set(node, key);
    for (const command of commands) {
      const fields = { ...context, ...commandFields(command), source: "control", dryRun: true };
      this.logger.info("command skipped", fields);
    }
    return true;
  }
}

/**
 * Schalter: `set`, wenn der gemeldete Zustand abweicht (unbekannt = senden); Wallbox: Befehle aus
 * `stepsFor`, das Strom, Freigabe und Phasen mit den Messwerten vergleicht (ohne Wartezeiten)
 */
function consumerCommands(
  decision: Decision,
  consumer: ControlConsumer,
  image: ProcessImage,
): CommandBody[] {
  const on = decision.action === "on";
  if (consumer.kind === "switch" && observationOf(consumer, image).on === on) return [];
  return stepsFor(decision, consumer, image).flatMap((step) =>
    "command" in step ? [step.command] : [],
  );
}
