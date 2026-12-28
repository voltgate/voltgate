// Zustand pro Verbraucher über die Zyklen: an/aus mit Zeiten, gelernte Leistung, Energie der Sitzung
import type { Decision } from "@voltgate/sdk/schema";
import type { ConsumerTimers } from "./allocator.js";
import type { ConsumerTimes } from "./control-store.js";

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
    currentLoweredAt: null,
    phaseBlockedUntil: null,
    limitOffAt: null,
    learnedPower: null,
    sessionEnergy: 0,
    lastTs: null,
  };
}

/**
 * Anfangszustand nach dem Start: mit gespeichertem Eintrag dessen Zustand und Zeiten (jede höchstens
 * `now`, falls die Uhr nach dem Neustart früher steht), sonst „aus seit dem Start“. Meldet das Gerät
 * einen anderen Zustand, gilt der Wechsel ab dieser Meldung (`observe`).
 */
export function restoredState(stored: ConsumerTimes | undefined, now: number): ConsumerState {
  if (!stored) return { ...initialState(), lastOff: now };
  const capped = (ts: number | null) => (ts === null ? null : Math.min(ts, now));
  return {
    ...initialState(),
    on: stored.on,
    since: capped(stored.since),
    lastOff: capped(stored.lastOff),
    lastPhaseSwitch: capped(stored.lastPhaseSwitch),
    // Einträge bis 0.25 kennen die Sperre an der Grenze nicht
    limitOffAt: capped(stored.limitOffAt ?? null),
  };
}

/** Teil des Zustands, der einen Neustart übersteht */
export function timesOf(state: ConsumerState): ConsumerTimes {
  const { on, since, lastOff, lastPhaseSwitch, limitOffAt } = state;
  return { on, since, lastOff, lastPhaseSwitch, limitOffAt };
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
