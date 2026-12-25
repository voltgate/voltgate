// Speichermodus pro Zyklus: Speicher, die Ziel einer aktiven Strategie sind, folgen deren Vorgabe
// `battery-mode`. Fehlt die Vorgabe, bleibt der Modus noch `BATTERY_GRACE_MS`, danach gilt `normal`.
// Hält ein Speicher („Halten, solange läuft“, `battery-hold.ts`), wird aus `normal` ein `hold`, auch
// ohne Strategie; `charge` und `hold` einer Strategie bleiben (→ ADR-039). Alle übrigen Speicher setzt
// die Regelung über `normalizeCandidates` auf `normal` (→ ADR-015).
import type {
  AppliedDirective,
  BatteryDecision,
  BatteryMode,
  Reason,
  SiteNode,
} from "@voltgate/sdk/schema";
import type { Hold } from "./battery-hold.js";
import { readingOf, type ProcessImage } from "./process-image.js";

/** So lange bleibt ein geführter Speicher ohne Vorgabe in seinem Modus */
export const BATTERY_GRACE_MS = 60_000;

export interface BatteryInput {
  nodes: readonly SiteNode[];
  image: ProcessImage;
  directives: readonly AppliedDirective[];
  /** Speicher mit aktiver Strategie */
  targeted: ReadonlySet<string>;
  /** Speicher, die gerade halten („Halten, solange läuft“) */
  holds: ReadonlyMap<string, Hold>;
  /** Zuletzt entschiedener Modus (dry-run: gilt als Zustand) */
  virtual: ReadonlyMap<string, BatteryMode>;
  /** Zeit der letzten Vorgabe je geführtem Speicher (`trackDirectives`) */
  lastDirective: ReadonlyMap<string, number>;
  dryRun: boolean;
}

/** Geführte Speicher: aktives Strategie-Ziel oder aktives Halten */
export function managedStorages(
  targeted: ReadonlySet<string>,
  holds: ReadonlyMap<string, Hold>,
): Set<string> {
  return new Set([...targeted, ...holds.keys()]);
}

export function batteryDecisions(input: BatteryInput): BatteryDecision[] {
  const managed = managedStorages(input.targeted, input.holds);
  return input.nodes
    .filter((node) => node.type === "storage" && managed.has(node.id))
    .map((node) => batteryDecision(node, input))
    .filter((decision) => decision !== null);
}

/** Basis aus Strategie bzw. Haltezeit; Halten macht aus `normal` (und kurz gehaltenem `hold`) `hold` */
function batteryDecision(node: SiteNode, input: BatteryInput): BatteryDecision | null {
  const reported = readingOf(input.image, node.id, "battery.control@1", "mode")?.value;
  if (reported === undefined) return null;
  const current = input.dryRun ? (input.virtual.get(node.id) ?? reported) : reported;
  const base = baseDecision(node.id, input, current as BatteryMode);
  const hold = input.holds.get(node.id);
  if (!hold || base.mode === "charge" || base.strategy) return withChange(node.id, base, current);
  const reason = holdReason(hold, input.nodes);
  return withChange(node.id, { mode: "hold", reason, strategy: false }, current);
}

interface BaseDecision {
  mode: BatteryMode;
  reason: Reason;
  /** Vorgabe einer Strategie mit `charge` bzw. `hold` (Halten ändert sie nicht) */
  strategy: boolean;
}

/** Vorgabe der Strategie; ohne sie bis `BATTERY_GRACE_MS` der Modus, sonst bzw. ohne Ziel `normal` */
function baseDecision(id: string, input: BatteryInput, current: BatteryMode): BaseDecision {
  const directive = input.targeted.has(id) ? directiveOf(input.directives, id) : undefined;
  if (directive) {
    const mode = directive.value as BatteryMode;
    return { mode, reason: directive.reason, strategy: mode !== "normal" };
  }
  const missing = input.image.ts - (input.lastDirective.get(id) ?? input.image.ts);
  if (input.targeted.has(id) && current !== "normal" && missing < BATTERY_GRACE_MS) {
    const reason = {
      key: "core.reason.batteryDirectiveMissing",
      params: { seconds: secs(missing) },
    };
    return { mode: current, reason, strategy: false };
  }
  return { mode: "normal", reason: { key: "core.reason.batteryNormal" }, strategy: false };
}

function withChange(storage: string, base: BaseDecision, current: unknown): BatteryDecision {
  return { storage, mode: base.mode, changed: current !== base.mode, reason: base.reason };
}

/** „Speicher halten: Wallbox läuft“ bzw. im Nachlauf „… lief bis vor 20 s“ */
function holdReason(hold: Hold, nodes: readonly SiteNode[]): Reason {
  const consumer = nodes.find((node) => node.id === hold.consumer)?.name ?? hold.consumer;
  if (hold.after === null) return { key: "core.reason.batteryHoldWhile", params: { consumer } };
  return { key: "core.reason.batteryHoldAfter", params: { consumer, seconds: hold.after } };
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
