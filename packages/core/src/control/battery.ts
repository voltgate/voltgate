// Speichermodus pro Zyklus: Speicher, die Ziel einer aktiven Strategie sind, folgen deren Vorgabe
// `battery-mode`. Fehlt die Vorgabe, bleibt der Modus noch `BATTERY_GRACE_MS`, danach gilt `normal`.
// Hält ein Speicher („Halten, solange läuft“, `battery-hold.ts`), wird aus `normal` ein `hold`, auch
// ohne Strategie; `charge` und `hold` einer Strategie bleiben (→ ADR-039). Alle übrigen Speicher setzt
// die Regelung über `normalizeCandidates` auf `normal` (→ ADR-015). Einen anderen Modus als den zuletzt
// gesendeten bekommt ein Speicher frühestens nach `BATTERY_SWITCH_INTERVAL_MS` (`modeLocked`); das
// Ende von `charge` wirkt sofort, ebenso `normal` im sicheren Zustand, ohne Netzanschluss, beim Wechsel
// in den Schattenbetrieb und beim Beenden.
import type {
  AppliedDirective,
  BatteryDecision,
  BatteryMode,
  Reason,
  SiteNode,
} from "@voltgate/sdk/schema";
import type { Hold } from "./battery-hold.js";
import { HOLD_MAX_MS } from "./consumer-running.js";
import { readingOf, type ProcessImage } from "./process-image.js";

/** So lange bleibt ein geführter Speicher ohne Vorgabe in seinem Modus */
export const BATTERY_GRACE_MS = 60_000;
/** Mindestabstand zwischen zwei verschiedenen Modi eines Speichers */
export const BATTERY_SWITCH_INTERVAL_MS = 60_000;

/** Zuletzt gesendeter Modus eines Speichers (im Schattenbetrieb: entschieden bzw. geloggt) */
export interface LastModeChange {
  mode: BatteryMode;
  at: number;
}

/**
 * Wechsel auf `wanted` noch gesperrt? Eine Wiederholung des zuletzt gesendeten Modus und das Ende von
 * `charge` nie (im Zweifel nicht aus dem Netz laden)
 */
export function modeLocked(
  current: unknown,
  wanted: BatteryMode,
  last: LastModeChange | undefined,
  now: number,
): boolean {
  if (!last || wanted === last.mode || current === "charge") return false;
  return now - last.at < BATTERY_SWITCH_INTERVAL_MS;
}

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
  /** Zuletzt gesendeter Modus je Speicher (Mindestabstand) */
  lastChange: ReadonlyMap<string, LastModeChange>;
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

/** Gewünschter Modus, unter Beachtung des Mindestabstands */
function batteryDecision(node: SiteNode, input: BatteryInput): BatteryDecision | null {
  const reported = readingOf(input.image, node.id, "battery.control@1", "mode")?.value;
  if (reported === undefined) return null;
  const current = (
    input.dryRun ? (input.virtual.get(node.id) ?? reported) : reported
  ) as BatteryMode;
  const { mode, reason } = wantedMode(node.id, input, current);
  const last = input.lastChange.get(node.id);
  const { ts } = input.image;
  if (mode === current || !modeLocked(current, mode, last, ts))
    return { storage: node.id, mode, changed: mode !== current, reason };
  const seconds = Math.ceil(((last?.at ?? ts) + BATTERY_SWITCH_INTERVAL_MS - ts) / 1000);
  const held = { key: "core.reason.batteryModeHeld", params: { seconds } };
  return { storage: node.id, mode: current, changed: false, reason: held };
}

interface BaseDecision {
  mode: BatteryMode;
  reason: Reason;
  /** Vorgabe einer Strategie */
  directed: boolean;
}

/**
 * Basis aus Strategie bzw. Haltezeit; Halten macht aus `normal` (und kurz gehaltenem `hold`) `hold`.
 * Ist das Halten abgelaufen, bleibt `normal`; ohne Vorgabe nennt der Grund den Verbraucher.
 */
function wantedMode(id: string, input: BatteryInput, current: BatteryMode): BaseDecision {
  const base = baseDecision(id, input, current);
  const hold = input.holds.get(id);
  if (!hold || base.mode === "charge" || (base.directed && base.mode === "hold")) return base;
  if (!hold.expired) return { ...base, mode: "hold", reason: holdReason(hold, input.nodes) };
  if (base.directed || base.mode !== "normal") return base;
  return { ...base, reason: holdReason(hold, input.nodes) };
}

/** Vorgabe der Strategie; ohne sie bis `BATTERY_GRACE_MS` der Modus, sonst bzw. ohne Ziel `normal` */
function baseDecision(id: string, input: BatteryInput, current: BatteryMode): BaseDecision {
  const directive = input.targeted.has(id) ? directiveOf(input.directives, id) : undefined;
  if (directive)
    return { mode: directive.value as BatteryMode, reason: directive.reason, directed: true };
  const missing = input.image.ts - (input.lastDirective.get(id) ?? input.image.ts);
  if (input.targeted.has(id) && current !== "normal" && missing < BATTERY_GRACE_MS) {
    const reason = {
      key: "core.reason.batteryDirectiveMissing",
      params: { seconds: secs(missing) },
    };
    return { mode: current, reason, directed: false };
  }
  return { mode: "normal", reason: { key: "core.reason.batteryNormal" }, directed: false };
}

/** „Speicher halten: Wallbox läuft“, im Nachlauf „… lief bis vor 20 s“, abgelaufen „Halten beendet“ */
function holdReason(hold: Hold, nodes: readonly SiteNode[]): Reason {
  const consumer = nodes.find((node) => node.id === hold.consumer)?.name ?? hold.consumer;
  if (hold.expired)
    return {
      key: "core.reason.batteryHoldExpired",
      params: { consumer, hours: HOLD_MAX_MS / 3_600_000 },
    };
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

/** Prüft den Mindestabstand für die Rückkehr auf `normal`; `current` = gemeldeter Modus */
export type NormalLocked = (storage: string, current: unknown) => boolean;

/**
 * Speicher mit gemeldetem Modus ≠ `normal` (Qualität `good`); `only` schränkt auf IDs ein, `locked`
 * lässt Speicher im Mindestabstand aus (nur für die Rückkehr nicht geführter Speicher)
 */
export function normalizeCandidates(
  nodes: readonly SiteNode[],
  image: ProcessImage,
  only?: ReadonlySet<string>,
  locked?: NormalLocked,
): (SiteNode & { device: string })[] {
  return nodes.filter((node): node is SiteNode & { device: string } => {
    if (node.type !== "storage" || !node.device || (only && !only.has(node.id))) return false;
    const reading = readingOf(image, node.id, "battery.control@1", "mode");
    if (reading?.quality !== "good" || reading.value === "normal") return false;
    return !locked?.(node.id, reading.value);
  });
}

function directiveOf(directives: readonly AppliedDirective[], storage: string) {
  return directives.find((d) => d.target === storage && d.kind === "battery-mode");
}

const secs = (ms: number) => Math.round(ms / 1000);
