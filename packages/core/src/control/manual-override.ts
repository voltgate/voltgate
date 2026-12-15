// Handschaltung am Gerät (`state-changed-externally` aus commands.ts), Verhalten nach `onManual`:
// `expire` setzt den Modus bis `expireAt` bzw. bis zum gegenteiligen Gerätezustand, `keep` ohne
// Ende, `ignore` schaltet zurück. Reine Funktionen; Speichern und Protokoll im ControlService.
import type { Decision, ManualOverride, ManualPolicy } from "@voltgate/sdk/schema";
import { reason } from "./allocator.js";

export type Action = "on" | "off";

export type ManualOutcome =
  | { kind: "set"; override: ManualOverride }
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
}

export function handleManual(input: ManualInput): ManualOutcome {
  const mode: Action = input.on ? "on" : "off";
  if (input.policy === "ignore") return { kind: "revert", action: input.on ? "off" : "on" };
  if (input.policy === "keep") {
    return { kind: "set", override: { mode, since: input.now, until: null } };
  }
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
 * `ignore`: Zurückschalten, bis das Gerät den Zustand meldet. Liefert die Entscheidungen und die
 * noch offenen Rückschaltungen.
 */
export function applyReverts(
  decisions: readonly Decision[],
  reverts: ReadonlyMap<string, Action>,
  isOn: (consumer: string) => boolean,
): { decisions: Decision[]; open: Map<string, Action> } {
  const open = new Map<string, Action>();
  const result = decisions.map((decision) => {
    const action = reverts.get(decision.consumer);
    if (action === undefined || isOn(decision.consumer) === (action === "on")) return decision;
    open.set(decision.consumer, action);
    const { consumer } = decision;
    return { consumer, action, changed: true, reason: reason("manualIgnored") };
  });
  return { decisions: result, open };
}
