// Phasenumschaltung der Wallbox (`charger.phases@1`): 3 → 1, wenn der Überschuss nur für eine Phase
// reicht, 1 → 3 umgekehrt. Beim Laden muss der Bedarf `phaseSwitchDelay` lang bestehen, und zwischen
// zwei Wechseln liegt dieselbe Zeit. Lädt die Wallbox nicht, gilt die passende Phasenzahl sofort,
// höchstens ein Wechsel in `MIN_SWITCH_INTERVAL_MS` (60 s). Beide Zeiten setzt `phaseInput` im
// Allokator. Fest eingestellte Phasen gelten sofort. Reine Funktion.
// Auf drei Phasen geht es erst mit `PHASE_UP_MARGIN_W` über der Mindestleistung, damit ein
// Überschuss, der um die Schwelle pendelt, nicht immer wieder umschaltet.
import { NOMINAL_VOLTAGE, type PhaseSwitch } from "@voltgate/sdk/schema";

export type Phases = 1 | 3;

/** So viel Überschuss über der Mindestleistung von drei Phasen verlangt der Wechsel von 1 auf 3 [W] */
export const PHASE_UP_MARGIN_W = 500;

export interface PhaseInput {
  setting: PhaseSwitch;
  /** So lange muss der Bedarf bestehen [s]; 0, solange die Wallbox nicht lädt */
  delay: number;
  /** Mindestabstand zum vorigen Wechsel [s] */
  gap: number;
  /** Die Wallbox kann umschalten (`charger.phases@1`) */
  switchable: boolean;
  phases: number;
  minCurrent: number;
  /** Ab diesem Überschuss [W] gilt eine Phase */
  onePhaseFrom: number;
  /** 1, wenn die eingestellte Höchstleistung für drei Phasen nicht reicht */
  maxPhases: Phases;
}

export interface PhaseTimers {
  phasePendingSince: number | null;
  lastPhaseSwitch: number | null;
}

/** Wechsel, der noch auf die Verzögerung bzw. den Mindestabstand wartet */
export interface PendingPhases {
  phases: Phases;
  seconds: number;
}

export interface PhaseChoice {
  phases: Phases;
  timers: PhaseTimers;
  pending?: PendingPhases;
}

export function choosePhases(
  input: PhaseInput,
  available: number,
  now: number,
  timers: PhaseTimers,
): PhaseChoice {
  const current: Phases = input.phases === 1 ? 1 : 3;
  if (!input.switchable) return { phases: current, timers };
  const wanted = wantedPhases(input, available, current);
  if (wanted === current)
    return { phases: current, timers: { ...timers, phasePendingSince: null } };
  if (input.setting !== "auto") return switched(wanted, now);
  return delayed(wanted, current, input, now, timers);
}

/**
 * Fest eingestellt oder nach Überschuss; reicht er für keine Phase, bleibt es. Lässt die
 * Höchstleistung nur eine Phase zu, gilt diese unabhängig vom Überschuss.
 */
function wantedPhases(input: PhaseInput, available: number, current: Phases): Phases {
  if (input.setting !== "auto") return input.setting === "1" ? 1 : 3;
  if (input.maxPhases === 1) return 1;
  const minimum = input.minCurrent * NOMINAL_VOLTAGE * 3;
  const threePhases = minimum + (current === 3 ? 0 : PHASE_UP_MARGIN_W);
  if (available >= threePhases) return 3;
  return available >= input.onePhaseFrom ? 1 : current;
}

function delayed(
  wanted: Phases,
  current: Phases,
  { delay, gap }: PhaseInput,
  now: number,
  timers: PhaseTimers,
): PhaseChoice {
  const since = timers.phasePendingSince ?? now;
  const last = timers.lastPhaseSwitch;
  const due = Math.max(since + delay * 1000, last === null ? 0 : last + gap * 1000);
  if (now >= due) return switched(wanted, now);
  const pending = { phases: wanted, seconds: Math.ceil((due - now) / 1000) };
  return { phases: current, timers: { ...timers, phasePendingSince: since }, pending };
}

function switched(wanted: Phases, now: number): PhaseChoice {
  return { phases: wanted, timers: { phasePendingSince: null, lastPhaseSwitch: now } };
}
