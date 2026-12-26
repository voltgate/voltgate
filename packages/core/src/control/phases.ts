// Phasenumschaltung der Wallbox (`charger.phases@1`): 3 → 1, wenn der Überschuss nur für eine Phase
// reicht, 1 → 3 umgekehrt, jeweils erst nach `phaseSwitchDelay` und höchstens ein Wechsel pro
// Verzögerung. Fest eingestellte Phasen gelten sofort. Reine Funktion. Die Verzögerung ist hier schon
// mindestens `MIN_SWITCH_INTERVAL_MS` (60 s): `phaseInput` im Allokator setzt die Untergrenze.
import { NOMINAL_VOLTAGE, type PhaseSwitch } from "@voltgate/sdk/schema";

export type Phases = 1 | 3;

export interface PhaseInput {
  setting: PhaseSwitch;
  /** Sekunden */
  delay: number;
  /** Die Wallbox kann umschalten (`charger.phases@1`) */
  switchable: boolean;
  phases: number;
  minCurrent: number;
  /** 1, wenn die eingestellte Höchstleistung für drei Phasen nicht reicht */
  maxPhases: Phases;
}

export interface PhaseTimers {
  phasePendingSince: number | null;
  lastPhaseSwitch: number | null;
}

export interface PhaseChoice {
  phases: Phases;
  timers: PhaseTimers;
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
  return delayed(wanted, current, input.delay * 1000, now, timers);
}

/**
 * Fest eingestellt oder nach Überschuss; reicht er für keine Phase, bleibt es. Lässt die
 * Höchstleistung nur eine Phase zu, gilt diese unabhängig vom Überschuss.
 */
function wantedPhases(input: PhaseInput, available: number, current: Phases): Phases {
  if (input.setting !== "auto") return input.setting === "1" ? 1 : 3;
  if (input.maxPhases === 1) return 1;
  const perPhase = input.minCurrent * NOMINAL_VOLTAGE;
  if (available >= perPhase * 3) return 3;
  return available >= perPhase ? 1 : current;
}

function delayed(
  wanted: Phases,
  current: Phases,
  delayMs: number,
  now: number,
  timers: PhaseTimers,
): PhaseChoice {
  const since = timers.phasePendingSince ?? now;
  const recent = timers.lastPhaseSwitch !== null && now - timers.lastPhaseSwitch < delayMs;
  if (now - since < delayMs || recent) {
    return { phases: current, timers: { ...timers, phasePendingSince: since } };
  }
  return switched(wanted, now);
}

function switched(wanted: Phases, now: number): PhaseChoice {
  return { phases: wanted, timers: { phasePendingSince: null, lastPhaseSwitch: now } };
}
