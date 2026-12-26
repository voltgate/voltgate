// Handschaltung am Gerät (`state-changed-externally` aus commands.ts), Verhalten nach `onManual`:
// `expire` setzt den Modus bis `expireAt` bzw. bis zum gegenteiligen Gerätezustand, `keep` ohne
// Ende, `ignore` schaltet zurück, höchstens einmal in `REVERT_INTERVAL_MS`, danach wie `expire`.
// Reine Funktionen; Speichern und Protokoll in `ManualSwitches`.
import type { Decision, ManualOverride, ManualPolicy } from "@voltgate/sdk/schema";
import { reason } from "./allocator.js";

export type Action = "on" | "off";

/** Abstand zwischen zwei Rückschaltungen je Verbraucher (→ ADR-015) */
export const REVERT_INTERVAL_MS = 600_000;

/** Diese Entscheidungen hält eine Rückschaltung auf „an“ ein: Grenzen, Sperre, fehlende Messung */
const NO_REVERT_ON = new Set(
  [
    ...["circuitLimit", "circuitLimitHold", "circuitUnmeasured", "batteryUnmeasured"],
    "chargerBelowMinimum",
  ].map((key) => reason(key).key),
);

export type ManualOutcome =
  /** `limited`: „ignorieren“ hat schon zurückgeschaltet, jetzt gilt „Modus mit Ablauf“ */
  | { kind: "set"; override: ManualOverride; limited?: boolean }
  | { kind: "clear" }
  | { kind: "revert"; action: Action };

export interface ManualInput {
  policy: ManualPolicy;
  /** Bestehende Handschaltung */
  current: ManualOverride | null;
  /** Neuer Zustand am Gerät */
  on: boolean;
  now: number;
  /** `HH:MM` */
  expireAt: string;
  /** Zeit der letzten Rückschaltung (nur `ignore`) */
  lastRevert?: number | null;
}

export function handleManual(input: ManualInput): ManualOutcome {
  const mode: Action = input.on ? "on" : "off";
  if (input.policy === "ignore") {
    if (!revertLimited(input)) return { kind: "revert", action: input.on ? "off" : "on" };
    const outcome = expireOutcome(input, mode);
    return outcome.kind === "set" ? { ...outcome, limited: true } : outcome;
  }
  if (input.policy === "keep") {
    return { kind: "set", override: { mode, since: input.now, until: null } };
  }
  return expireOutcome(input, mode);
}

function revertLimited(input: ManualInput): boolean {
  const last = input.lastRevert ?? null;
  return last !== null && input.now - last < REVERT_INTERVAL_MS;
}

function expireOutcome(input: ManualInput, mode: Action): ManualOutcome {
  if (input.current && input.current.mode !== mode) return { kind: "clear" };
  const until = nextExpiry(input.now, input.expireAt);
  return { kind: "set", override: { mode, since: input.now, until } };
}

/** Nächster Zeitpunkt `HH:MM` (Ortszeit) nach `now` */
export function nextExpiry(now: number, time: string): number {
  const [hours = 0, minutes = 0] = time.split(":").map(Number);
  const at = new Date(now);
  at.setHours(hours, minutes, 0, 0);
  if (at.getTime() <= now) at.setDate(at.getDate() + 1);
  return at.getTime();
}

/** `HH:MM` in Ortszeit */
export function timeOfDay(ms: number): string {
  const at = new Date(ms);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${pad(at.getHours())}:${pad(at.getMinutes())}`;
}

export function expired(override: ManualOverride, now: number): boolean {
  return override.until !== null && now >= override.until;
}

/**
 * `ignore`: Zurückschalten, bis das Gerät den Zustand meldet. Nicht erreichbare Verbraucher (etwa im
 * Schutzzustand) schaltet die Regelung nie zurück; ihre Rückschaltung entfällt. Das gilt auch für
 * „an“ gegen eine Grenze oder ohne Messung: Bliebe sie offen, schaltete sie nach der Sperre ohne
 * Überschuss ein. Liefert die Entscheidungen und die noch offenen Rückschaltungen.
 */
export function applyReverts(
  decisions: readonly Decision[],
  reverts: ReadonlyMap<string, Action>,
  isOn: (consumer: string) => boolean,
  reachable: (consumer: string) => boolean,
): { decisions: Decision[]; open: Map<string, Action> } {
  const open = new Map<string, Action>();
  const result = decisions.map((decision) => {
    const action = reverts.get(decision.consumer);
    if (action === undefined || isOn(decision.consumer) === (action === "on")) return decision;
    if (!reachable(decision.consumer)) return decision;
    if (action === "on" && NO_REVERT_ON.has(decision.reason.key)) return decision;
    open.set(decision.consumer, action);
    const { consumer } = decision;
    return { consumer, action, changed: true, reason: reason("manualIgnored") };
  });
  return { decisions: result, open };
}
