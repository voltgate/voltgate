// Vorgaben der Strategien: prüfen (Form, Ziel, Art passend zur Capability, `until` in der Zukunft)
// und pro Ziel entscheiden, welche gilt. Reine Funktionen ohne Uhr und I/O.
import { schemaIssues } from "@voltgate/sdk/internal";
import {
  Directive,
  type AppliedDirective,
  type BatteryMode,
  type DirectiveKind,
  type SiteNode,
} from "@voltgate/sdk/schema";
import { readingOf, type ProcessImage } from "./process-image.js";

/** Herkunft einer Vorgabe; `priority` 1 gewinnt */
export interface StrategyRef {
  addon: string;
  id: string;
  /** i18n-Schlüssel des Namens */
  name: string;
  priority: number;
}

export interface DirectiveCheck {
  now: number;
  nodes: ReadonlyMap<string, SiteNode>;
  image: ProcessImage;
  /** Aktive Ziele der Strategie */
  targets: ReadonlySet<string>;
}

/** Gültige Vorgabe oder der Grund, warum sie verworfen wird */
export type CheckedDirective = { ok: true; directive: Directive } | { ok: false; problem: string };

const BATTERY_MODES: readonly BatteryMode[] = ["normal", "hold", "charge"];
/** Größte Mindestleistung einer Wallbox [W] */
const MAX_MIN_POWER = 100_000;

export function checkDirective(
  raw: unknown,
  ref: StrategyRef,
  check: DirectiveCheck,
): CheckedDirective {
  const issue = schemaIssues(Directive, raw)[0];
  if (issue) return fail(`${issue.path || "directive"}: ${issue.message}`);
  const directive = raw as Directive;
  if (!directive.reason.key.startsWith(`${ref.addon}.`))
    return fail(`reason must start with "${ref.addon}."`);
  if (!(directive.until > check.now)) return fail("until is not in the future");
  if (!check.targets.has(directive.target)) return fail(`${directive.target} is not a target`);
  const node = check.nodes.get(directive.target);
  if (!node) return fail(`node ${directive.target} not found`);
  const problem = kindProblem(directive, node, check.image);
  return problem ? fail(problem) : { ok: true, directive };
}

function fail(problem: string): CheckedDirective {
  return { ok: false, problem };
}

/** Art passend zum Knoten: Verbraucher schalten, Wallbox mit Mindestleistung, Speicher mit Modus */
function kindProblem(directive: Directive, node: SiteNode, image: ProcessImage): string | null {
  const { kind, value } = directive;
  if (kind === "battery-mode") {
    if (node.type !== "storage" || !readingOf(image, node.id, "battery.control@1", "mode"))
      return "battery-mode needs a storage with battery.control@1";
    return BATTERY_MODES.includes(value as BatteryMode) ? null : "value must be a battery mode";
  }
  const switchable = node.capability === "switch@1" || node.capability === "charger@1";
  if (node.type !== "consumer" || !switchable) return `${kind} needs a switch or charger`;
  if (kind !== "min-power") return value === undefined ? null : `${kind} takes no value`;
  if (node.capability !== "charger@1") return "min-power needs a charger";
  const valid = typeof value === "number" && value > 0 && value <= MAX_MIN_POWER;
  return valid ? null : `value must be 1–${MAX_MIN_POWER} W`;
}

/** Gruppe, in der sich Vorgaben ausschließen: Schalten eines Verbrauchers bzw. Speichermodus */
export function directiveGroup(kind: DirectiveKind): "consumer" | "battery" {
  return kind === "battery-mode" ? "battery" : "consumer";
}

export interface Candidate {
  ref: StrategyRef;
  directive: Directive;
}

/**
 * Pro Ziel und Gruppe gewinnt die Strategie mit der höchsten Priorität (kleinste Zahl); innerhalb
 * einer Strategie die erste Vorgabe
 */
export function arbitrate(candidates: readonly Candidate[]): AppliedDirective[] {
  const sorted = [...candidates].sort((a, b) => a.ref.priority - b.ref.priority);
  const winners = new Map<string, AppliedDirective>();
  for (const { ref, directive } of sorted) {
    const key = `${directive.target}|${directiveGroup(directive.kind)}`;
    if (winners.has(key)) continue;
    winners.set(key, { ...directive, addon: ref.addon, strategy: ref.id, name: ref.name });
  }
  return [...winners.values()];
}
