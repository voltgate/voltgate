// Zustand pro Verbraucher über die Zyklen: an/aus mit Zeiten, gelernte Leistung, Energie der Sitzung
import type { Decision } from "@voltgate/sdk/schema";
import type { ConsumerTimers } from "./allocator.js";

export interface ConsumerState extends ConsumerTimers {
  on: boolean;
  /** Gleitender Mittelwert von `meter.power`, solange das Gerät an ist */
  learnedPower: number | null;
  /** Energie seit dem Einschalten [Wh] */
  sessionEnergy: number;
  lastTs: number | null;
}

/** Gewicht eines neuen Messwerts im gleitenden Mittel */
export const LEARN_WEIGHT = 0.2;
/** Darunter gilt ein eingeschaltetes Gerät als leer (z. B. Trockner fertig) */
export const LEARN_MIN_POWER = 10;

export interface DeviceObservation {
  /** Zustand am Gerät oder `null`, wenn unbekannt */
  on: boolean | null;
  power: number | null;
}

export function initialState(): ConsumerState {
  return {
    on: false,
    since: null,
    lastOff: null,
    pendingOnSince: null,
    pendingOffSince: null,
    phasePendingSince: null,
    lastPhaseSwitch: null,
    currentRaisedAt: null,
    phaseBlockedUntil: null,
    learnedPower: null,
    sessionEnergy: 0,
    lastTs: null,
  };
}

/**
 * Übernimmt den Gerätezustand (`followDevice`, also nicht im dry-run), lernt die Leistung und
 * zählt die Energie der Sitzung
 */
export function observe(
  state: ConsumerState,
  device: DeviceObservation,
  now: number,
  followDevice: boolean,
): ConsumerState {
  const switched = followDevice && device.on !== null ? transition(state, device.on, now) : state;
  const running = device.on === true && device.power !== null;
  const hours = state.lastTs === null ? 0 : (now - state.lastTs) / 3_600_000;
  const energy = running ? (device.power ?? 0) * hours : 0;
  return {
    ...switched,
    learnedPower: running ? learn(state.learnedPower, device.power ?? 0) : state.learnedPower,
    sessionEnergy: switched.sessionEnergy + energy,
    lastTs: now,
  };
}

/** Im dry-run gilt die Entscheidung als Zustand (Schattenbetrieb) */
export function applyDecision(
  state: ConsumerState,
  decision: Decision,
  now: number,
): ConsumerState {
  return transition(state, decision.action === "on", now);
}

function transition(state: ConsumerState, on: boolean, now: number): ConsumerState {
  if (on === state.on) return state;
  return on ? { ...state, on, since: now, sessionEnergy: 0 } : { ...state, on, lastOff: now };
}

function learn(previous: number | null, power: number): number | null {
  if (power < LEARN_MIN_POWER) return previous;
  if (previous === null) return Math.round(power);
  return Math.round(previous + LEARN_WEIGHT * (power - previous));
}
