// Speichermodus pro Zyklus: Speicher, die Ziel einer aktiven Strategie sind, folgen deren Vorgabe
// `battery-mode`. Fehlt die Vorgabe, bleibt der Modus noch `BATTERY_GRACE_MS`, danach gilt `normal`.
// Alle übrigen Speicher setzt die Regelung über `normalizeCandidates` auf `normal` (→ ADR-015).
import type {
  AppliedDirective,
  BatteryDecision,
  BatteryMode,
  SiteNode,
} from "@voltgate/sdk/schema";
import { readingOf, type ProcessImage } from "./process-image.js";

/** So lange bleibt ein geführter Speicher ohne Vorgabe in seinem Modus */
export const BATTERY_GRACE_MS = 60_000;

export interface BatteryInput {
  nodes: readonly SiteNode[];
  image: ProcessImage;
  directives: readonly AppliedDirective[];
  /** Speicher mit aktiver Strategie */
  targeted: ReadonlySet<string>;
  /** Zuletzt entschiedener Modus (dry-run: gilt als Zustand) */
  virtual: ReadonlyMap<string, BatteryMode>;
  /** Zeit der letzten Vorgabe je geführtem Speicher (`trackDirectives`) */
  lastDirective: ReadonlyMap<string, number>;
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
  const current = input.dryRun ? (input.virtual.get(node.id) ?? reported) : reported;
  const directive = directiveOf(input.directives, node.id);
  if (directive) {
    const mode = directive.value as BatteryMode;
    return { storage: node.id, mode, changed: current !== mode, reason: directive.reason };
  }
  const missing = input.image.ts - (input.lastDirective.get(node.id) ?? input.image.ts);
  if (current !== "normal" && missing < BATTERY_GRACE_MS) {
    const reason = {
      key: "core.reason.batteryDirectiveMissing",
      params: { seconds: secs(missing) },
    };
    return { storage: node.id, mode: current as BatteryMode, changed: false, reason };
  }
  const reason = { key: "core.reason.batteryNormal" };
  return { storage: node.id, mode: "normal", changed: current !== "normal", reason };
}

/**
 * Pflegt die Zeit der letzten Vorgabe je geführtem Speicher; ohne Eintrag (Start, neues Ziel)
 * beginnt die Haltezeit jetzt. Nicht mehr geführte Speicher fallen heraus.
 */
export function trackDirectives(
  last: Map<string, number>,
  targeted: ReadonlySet<string>,
  directives: readonly AppliedDirective[],
  now: number,
): void {
  for (const id of [...last.keys()]) if (!targeted.has(id)) last.delete(id);
  for (const id of targeted) {
    if (directiveOf(directives, id) || !last.has(id)) last.set(id, now);
  }
}

/** Speicher mit gemeldetem Modus ≠ `normal` (Qualität `good`); `only` schränkt auf IDs ein */
export function normalizeCandidates(
  nodes: readonly SiteNode[],
  image: ProcessImage,
  only?: ReadonlySet<string>,
): (SiteNode & { device: string })[] {
  return nodes.filter((node): node is SiteNode & { device: string } => {
    if (node.type !== "storage" || !node.device || (only && !only.has(node.id))) return false;
    const reading = readingOf(image, node.id, "battery.control@1", "mode");
    return reading?.quality === "good" && reading.value !== "normal";
  });
}

function directiveOf(directives: readonly AppliedDirective[], storage: string) {
  return directives.find((d) => d.target === storage && d.kind === "battery-mode");
}

const secs = (ms: number) => Math.round(ms / 1000);
