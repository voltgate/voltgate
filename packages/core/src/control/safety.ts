// Sicherheit: Fehlt der gute Netzwert (Qualität `good` und höchstens `GRID_MAX_AGE_MS` alt), bleibt
// bis `holdAfterStale` (gezählt ab dem Zeitstempel des letzten guten Werts) die letzte Entscheidung.
// Danach gehen Smart-Verbraucher in ihren sicheren Zustand (`on` nicht hinter einem Kreis ohne
// Messung), Modus `on`/`off` bleibt, alle Speicher gehen auf `normal`. Nach dem Start wird erst nach
// 2 Zyklen geschaltet; ohne Netzanschluss im Baum gar nicht, die Speicher gehen auch dann auf `normal`.
import type { Decision, Reason } from "@voltgate/sdk/schema";
import {
  decisionOf,
  modeReason,
  reason,
  unreachableReason,
  type AllocConsumer,
  type AllocResult,
  type ConsumerTimers,
  type LimitViolation,
} from "./allocator.js";
import type { Reading } from "./process-image.js";

/** Höchstalter des Netzwerts: Ein älterer Wert gilt auch mit Qualität `good` als veraltet */
export const GRID_MAX_AGE_MS = 30_000;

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
    const fresh = reading !== undefined && now - reading.ts <= GRID_MAX_AGE_MS;
    if (fresh && reading.quality === "good" && typeof reading.value === "number") {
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
  /** Verbraucher hinter einem Kreis ohne Messung → Name des Kreises */
  unmeasured: ReadonlyMap<string, string>;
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
  /** Sicherer Zustand der Verbraucher */
  safe: boolean;
  /** Alle Speicher auf `normal`, auch geführte (sicherer Zustand, kein Netzanschluss) */
  normalizeAll: boolean;
  /** Die Verteilung gilt (kein Halten, keine Startphase, kein sicherer Zustand) */
  active: boolean;
}

export function applySafety(input: SafetyInput): SafetyResult {
  if (input.gridName === null)
    return { ...held(input, reason("noGrid"), reason("noGrid")), normalizeAll: true };
  if (!input.grid.good) return staleGrid(input, input.gridName);
  if (!input.started || !input.result) return held(input, reason("startup"), null);
  return { ...input.result, pause: null, safe: false, normalizeAll: false, active: true };
}

function staleGrid(input: SafetyInput, device: string): SafetyResult {
  const age = Math.round(input.grid.age / 1000);
  const pause = reason("gridStale", { device, age });
  if (input.grid.age <= input.holdAfterStaleMs) return held(input, pause, pause);
  const decisions = input.consumers.map((consumer) =>
    safeDecision(consumer, age, input.unmeasured.get(consumer.id)),
  );
  return { ...empty(input), decisions, pause, safe: true, normalizeAll: true, active: false };
}

/** Alle behalten ihren Zustand; keine Befehle */
function held(input: SafetyInput, why: Reason, pause: Reason | null): SafetyResult {
  const decisions = input.consumers.map((consumer) => keep(consumer, why));
  return { ...empty(input), decisions, pause, safe: false, normalizeAll: false, active: false };
}

/**
 * Smart → `safeState`; Modus `on`/`off` und nicht erreichbare Verbraucher bleiben. `on` schaltet
 * einen Verbraucher hinter einem Kreis ohne Messung (`circuit`) nicht ein.
 */
function safeDecision(consumer: AllocConsumer, age: number, circuit?: string): Decision {
  if (!consumer.reachable) return keep(consumer, unreachableReason(consumer));
  if (consumer.mode !== "smart") return keep(consumer, modeReason(consumer));
  const state = consumer.params.safeState;
  const why = reason("safeState", { age });
  if (state === "hold") return keep(consumer, why);
  if (state === "on" && !consumer.on && circuit !== undefined) {
    return keep(consumer, reason("circuitUnmeasured", { circuit }));
  }
  return decisionOf(consumer, state === "on", why, consumer.on !== (state === "on"));
}

function keep(consumer: AllocConsumer, why: Reason): Decision {
  return decisionOf(consumer, consumer.on, why, false);
}

type Outcome = "decisions" | "pause" | "safe" | "normalizeAll" | "active";

function empty(input: SafetyInput): Omit<SafetyResult, Outcome> {
  const timers = new Map(input.consumers.map((consumer) => [consumer.id, consumer.timers]));
  return { available: null, timers, violations: [], limiting: [] };
}
