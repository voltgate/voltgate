// Läuft ein Verbraucher? Grundlage für „Halten, solange läuft“ am Speicher (→ ADR-039). Im Zweifel
// „läuft nicht“: Ein nicht erreichbarer Verbraucher hält keinen Speicher, einer ohne Messwert
// höchstens `HOLD_MAX_MS` nach dem Einschalten.
import type { ConsumerState } from "./consumer-state.js";
import type { ControlConsumer } from "./consumers.js";
import { isReachable } from "./cycle.js";
import { readingOf, type ProcessImage } from "./process-image.js";

/** Darüber zählt ein Verbraucher ohne Ladestatus als laufend */
export const RUNNING_POWER_W = 100;
/** So lange nach dem Einschalten zählt ein Verbraucher ohne Messwert höchstens als laufend */
export const HOLD_MAX_MS = 12 * 3_600_000;

/** `expired`: eingeschaltet und ohne Messwert, aber länger als `HOLD_MAX_MS` */
export type RunState = "running" | "expired" | "stopped";

/**
 * Wallbox: Status `charging` mit Qualität `good`; sonst gemessene Leistung (`good`) über
 * `RUNNING_POWER_W`, ohne Messwert der Schaltzustand der Regelung (`state`) bis `HOLD_MAX_MS`. Gilt
 * auch für Verbraucher ohne „Schalten erlauben“ (Art `meter`).
 */
export function runState(
  consumer: ControlConsumer,
  image: ProcessImage,
  state: Pick<ConsumerState, "on" | "since"> | undefined,
  now: number,
): RunState {
  const { id } = consumer.node;
  const status = readingOf(image, id, "charger@1", "status");
  if (status !== undefined)
    return runningIf(status.quality === "good" && status.value === "charging");
  const power = readingOf(image, id, "meter.power@1", "power");
  if (power !== undefined && power.quality !== "good") return "stopped";
  if (typeof power?.value === "number") return runningIf(power.value > RUNNING_POWER_W);
  if (consumer.kind === "meter" || !isReachable(consumer, image) || !state?.on) return "stopped";
  return state.since !== null && now - state.since >= HOLD_MAX_MS ? "expired" : "running";
}

const runningIf = (running: boolean): RunState => (running ? "running" : "stopped");
