// Sicherheit: Fehlt der gute Netzwert, bleibt bis `holdAfterStale` (gezählt ab dem Zeitstempel des
// letzten guten Werts) die letzte Entscheidung. Danach gehen Smart-Verbraucher in ihren sicheren
// Zustand, Modus `on`/`off` bleibt, die Batterie geht auf `normal`. Nach dem Start wird erst nach
// 2 Zyklen geschaltet; ohne Netzanschluss im Baum gar nicht.
import type { Decision, Reason } from "@voltgate/sdk/schema";
import {
  decisionOf,
  modeReason,
  reason,
  type AllocConsumer,
  type AllocResult,
  type ConsumerTimers,
  type LimitViolation,
} from "./allocator.js";
import type { Reading } from "./process-image.js";

export interface GridHealth {
  good: boolean;
  /** ms seit dem letzten guten Netzwert (bzw. seit dem ersten Zyklus) */
  age: number;
}

/** Merkt sich den Zeitstempel des letzten guten Netzwerts */
export class GridWatch {
  private lastGood: number | null = null;
  private firstCycle: number | null = null;

  update(reading: Reading | undefined, now: number): GridHealth {
    this.firstCycle ??= now;
    if (reading?.quality === "good" && typeof reading.value === "number") {
      this.lastGood = Math.max(this.lastGood ?? 0, reading.ts);
      return { good: true, age: now - this.lastGood };
    }
    return { good: false, age: now - (this.lastGood ?? this.firstCycle) };
  }
}

export interface SafetyInput {
  /** Verteilung; `null` ohne guten Netzwert */
  result: AllocResult | null;
  consumers: readonly AllocConsumer[];
  grid: GridHealth;
  /** Name des Netzzählers; `null` ohne Netzanschluss im Baum */
  gridName: string | null;
  holdAfterStaleMs: number;
  /** Startphase vorbei */
  started: boolean;
}

export interface SafetyResult {
  available: number | null;
  decisions: Decision[];
  timers: Map<string, ConsumerTimers>;
  violations: LimitViolation[];
  /** Knoten, deren Grenze gegriffen hat (nur wenn die Verteilung gilt) */
  limiting: string[];
  /** Grund, warum die Regelung nicht verteilt (Banner), sonst `null` */
  pause: Reason | null;
  /** Sicherer Zustand: Batterien in den Normalbetrieb */
  safe: boolean;
  /** Die Verteilung gilt (kein Halten, keine Startphase, kein sicherer Zustand) */
  active: boolean;
}

export function applySafety(input: SafetyInput): SafetyResult {
  if (input.gridName === null) return held(input, reason("noGrid"), reason("noGrid"));
  if (!input.grid.good) return staleGrid(input, input.gridName);
  if (!input.started || !input.result) return held(input, reason("startup"), null);
  return { ...input.result, pause: null, safe: false, active: true };
}

function staleGrid(input: SafetyInput, device: string): SafetyResult {
  const age = Math.round(input.grid.age / 1000);
  const pause = reason("gridStale", { device, age });
  if (input.grid.age <= input.holdAfterStaleMs) return held(input, pause, pause);
  const decisions = input.consumers.map((consumer) => safeDecision(consumer, age));
  return { ...empty(input), decisions, pause, safe: true, active: false };
}

/** Alle behalten ihren Zustand; keine Befehle */
function held(input: SafetyInput, why: Reason, pause: Reason | null): SafetyResult {
  const decisions = input.consumers.map((consumer) => keep(consumer, why));
  return { ...empty(input), decisions, pause, safe: false, active: false };
}

/** Smart → `safeState`; Modus `on`/`off` und nicht erreichbare Verbraucher bleiben */
function safeDecision(consumer: AllocConsumer, age: number): Decision {
  if (!consumer.reachable) return keep(consumer, reason("unreachable"));
  if (consumer.mode !== "smart") return keep(consumer, modeReason(consumer));
  const state = consumer.params.safeState;
  const why = reason("safeState", { age });
  if (state === "hold") return keep(consumer, why);
  return decisionOf(consumer, state === "on", why, consumer.on !== (state === "on"));
}

function keep(consumer: AllocConsumer, why: Reason): Decision {
  return decisionOf(consumer, consumer.on, why, false);
}

function empty(input: SafetyInput): Omit<SafetyResult, "decisions" | "pause" | "safe" | "active"> {
  const timers = new Map(input.consumers.map((consumer) => [consumer.id, consumer.timers]));
  return { available: null, timers, violations: [], limiting: [] };
}
