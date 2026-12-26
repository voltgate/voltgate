// Sicherer Zustand der Verbraucher, wenn der Netzwert zu lange fehlt (rein, → ADR-015): Smart →
// `safeState`, Modus `on`/`off` bleibt. Die Grenzen der Stromkreise gelten weiter: Laufendes geht über
// der Grenze eines gemessenen Kreises aus, eingeschaltet wird nur, wenn alle Kreise auf dem Pfad
// gemessen sind. In Prioritätsreihenfolge; jede Zuteilung belegt die Grenzen.
import type { Decision, Reason } from "@voltgate/sdk/schema";
import {
  blockedReason,
  chargerCap,
  decidedLoad,
  decisionOf,
  limitedOff,
  limitHold,
  limitNeedOf,
  limitNodeNames,
  maxCurrentOf,
  modeReason,
  offTimeHold,
  overLimit,
  reason,
  unreachableReason,
  type AllocConsumer,
  type AllocResult,
  type LimitContext,
} from "./allocator.js";
import { capOf, occupy, type Headrooms } from "./circuits.js";

export type SafeDecisions = Pick<AllocResult, "decisions" | "timers" | "violations">;

/** Entscheidung mit dem Knoten, dessen Grenze sie bestimmt hat */
interface SafeStep {
  decision: Decision;
  limitedBy?: string;
  /** Beginn der Sperre nach einer Abschaltung an der Grenze */
  limitOffAt?: number | null;
}

/** `age`: Sekunden seit dem letzten guten Netzwert */
export function safeDecisions(
  consumers: readonly AllocConsumer[],
  headrooms: Headrooms,
  now: number,
  age: number,
): SafeDecisions {
  const rooms: Headrooms = new Map(headrooms);
  const names = limitNodeNames(headrooms);
  const result: SafeDecisions = { decisions: [], timers: new Map(), violations: [] };
  for (const consumer of consumers) {
    const step = safeStep(consumer, age, { now, names, cap: capOf(consumer.path, rooms) });
    const { id, mode, timers } = consumer;
    occupy(consumer.path, rooms, decidedLoad(consumer, step.decision));
    result.decisions.push(step.decision);
    result.timers.set(id, { ...timers, limitOffAt: step.limitOffAt ?? timers.limitOffAt });
    if (step.limitedBy !== undefined)
      result.violations.push({ consumer: id, node: step.limitedBy, mode });
  }
  return result;
}

function safeStep(consumer: AllocConsumer, age: number, ctx: LimitContext): SafeStep {
  if (!consumer.reachable) return keep(consumer, unreachableReason(consumer));
  if (consumer.mode === "off") return keep(consumer, modeReason(consumer));
  const smart = consumer.mode === "smart";
  const why = smart ? reason("safeState", { age }) : modeReason(consumer);
  const state = consumer.params.safeState;
  if (smart && state === "off") return { decision: decisionOf(consumer, false, why, consumer.on) };
  if (consumer.on) return stayOn(consumer, why, ctx);
  return smart && state === "on" ? switchOn(consumer, why, ctx) : stayOff(consumer, why, ctx);
}

/** Läuft und soll weiterlaufen: nur über der Grenze eines gemessenen Kreises bzw. blockiert aus */
function stayOn(consumer: AllocConsumer, why: Reason, ctx: LimitContext): SafeStep {
  const over = overLimit(consumer, ctx.cap.measured);
  if (over) return limited(consumer, over, ctx);
  const blocked = blockedReason(consumer);
  if (blocked) return { decision: decisionOf(consumer, false, blocked, true) };
  const { charger } = consumer;
  if (!charger) return keep(consumer, why);
  const upper = Math.min(maxCurrentOf(consumer), chargerCap(consumer, ctx.cap.measured));
  const current = Math.max(charger.minCurrent, Math.min(charger.current, upper));
  return { decision: decisionOf(consumer, true, why, current !== charger.current, current) };
}

/** Aus, sicherer Zustand `on`: nur mit Messung aller Kreise, passendem Bedarf und ohne Sperre */
function switchOn(consumer: AllocConsumer, why: Reason, ctx: LimitContext): SafeStep {
  const { cap, names, now } = ctx;
  if (cap.unmeasured !== null) {
    const circuit = names.get(cap.unmeasured) ?? cap.unmeasured;
    return keep(consumer, reason("circuitUnmeasured", { circuit }));
  }
  const over = overLimit(consumer, cap);
  if (over) return limited(consumer, over, ctx);
  // Ohne bekannte Leistung lässt sich eine Grenze nicht prüfen
  if (cap.node !== null && limitNeedOf(consumer) === null) return keep(consumer, reason("noPower"));
  const held = limitHold(consumer, ctx) ?? offTimeHold(consumer, now);
  return held ? keep(consumer, held) : { decision: decisionOf(consumer, true, why, true) };
}

/** Aus und bleibt aus (`hold` bzw. Modus `on`); im Modus `on` mit dem Grund, der es verhindert */
function stayOff(consumer: AllocConsumer, why: Reason, ctx: LimitContext): SafeStep {
  if (consumer.mode !== "on") return keep(consumer, why);
  const over = overLimit(consumer, ctx.cap.measured);
  if (over) return limited(consumer, over, ctx);
  return keep(consumer, blockedReason(consumer) ?? limitHold(consumer, ctx) ?? why);
}

function limited(consumer: AllocConsumer, node: string, ctx: LimitContext): SafeStep {
  const { decision, timers } = limitedOff(consumer, node, ctx);
  return { decision, limitedBy: node, limitOffAt: timers.limitOffAt };
}

function keep(consumer: AllocConsumer, why: Reason): SafeStep {
  return { decision: decisionOf(consumer, consumer.on, why, false) };
}
