// Speichermodus pro Zyklus: Speicher, die Ziel einer aktiven Strategie sind, folgen deren Vorgabe
// `battery-mode`; ohne Vorgabe gilt `normal`. Andere Speicher fasst die Regelung nicht an.
import type {
  AppliedDirective,
  BatteryDecision,
  BatteryMode,
  SiteNode,
} from "@voltgate/sdk/schema";
import { readingOf, type ProcessImage } from "./process-image.js";

export interface BatteryInput {
  nodes: readonly SiteNode[];
  image: ProcessImage;
  directives: readonly AppliedDirective[];
  /** Speicher mit aktiver Strategie */
  targeted: ReadonlySet<string>;
  /** Zuletzt entschiedener Modus (dry-run: gilt als Zustand) */
  virtual: ReadonlyMap<string, BatteryMode>;
  dryRun: boolean;
}

export function batteryDecisions(input: BatteryInput): BatteryDecision[] {
  return input.nodes
    .filter((node) => node.type === "storage" && input.targeted.has(node.id))
    .map((node) => batteryDecision(node, input))
    .filter((decision) => decision !== null);
}

function batteryDecision(node: SiteNode, input: BatteryInput): BatteryDecision | null {
  const reported = readingOf(input.image, node.id, "battery.control@1", "mode")?.value;
  if (reported === undefined) return null;
  const directive = input.directives.find((d) => d.target === node.id && d.kind === "battery-mode");
  const mode = (directive?.value as BatteryMode | undefined) ?? "normal";
  const reason = directive?.reason ?? { key: "core.reason.batteryNormal" };
  const current = input.dryRun ? (input.virtual.get(node.id) ?? reported) : reported;
  return { storage: node.id, mode, changed: current !== mode, reason };
}
