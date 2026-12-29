// Zustand der Verbraucher über die Zyklen: Gerätezustand übernehmen, Entscheidungen und Schutzzeiten
// nachführen, speichern und nach einem Neustart wiederherstellen; dazu Laufzustand und Einträge fürs
// Abbild der Strategien. Die Regeln je Verbraucher stehen in `consumer-state.ts`.
import type { Clock } from "@voltgate/sdk";
import type { Decision, ImageCharger, ImageConsumer } from "@voltgate/sdk/schema";
import { chargerBounds, type ConsumerTimers } from "./allocator.js";
import { runState, type RunState } from "./consumer-running.js";
import {
  applyDecision,
  observe,
  restoredState,
  timesOf,
  type ConsumerState,
} from "./consumer-state.js";
import type { ControlConsumer } from "./consumers.js";
import type { ConsumerTimes, ControlStore } from "./control-store.js";
import { allocationConsumers, isReachable, observationOf, type CycleState } from "./cycle.js";
import type { ProcessImage } from "./process-image.js";
import { PHASE_BLOCK_MS } from "./write.js";

export class ConsumerStates {
  private states = new Map<string, ConsumerState>();
  /** Zuletzt gespeicherte bzw. beim Start geladene Schutzzeiten (Vergleichsstand) */
  private savedTimes: Map<string, ConsumerTimes> | null = null;

  constructor(
    private readonly store: Pick<ControlStore, "consumerTimes" | "setConsumerTimes">,
    private readonly clock: Pick<Clock, "now">,
  ) {}

  all(): ReadonlyMap<string, ConsumerState> {
    return this.states;
  }

  get(id: string): ConsumerState | undefined {
    return this.states.get(id);
  }

  isOn(id: string): boolean {
    return this.states.get(id)?.on ?? false;
  }

  /** Gerätezustand übernehmen (nicht im dry-run), Leistung lernen, Energie zählen */
  observe(cycle: CycleState): void {
    const next = new Map<string, ConsumerState>();
    const follow = !cycle.settings.dryRun;
    const stored = this.loadedTimes();
    for (const consumer of cycle.consumers) {
      const { id } = consumer.node;
      const previous = this.states.get(id) ?? restoredState(stored.get(id), cycle.image.ts);
      const observation = observationOf(consumer, cycle.image);
      next.set(id, observe(previous, observation, cycle.image.ts, follow));
    }
    this.states = next;
  }

  /** Zeiten aus der Verteilung übernehmen; im dry-run gilt die Entscheidung als Zustand */
  apply(decision: Decision, timers: ConsumerTimers | undefined, cycle: CycleState): void {
    const state = this.states.get(decision.consumer);
    if (!state) return;
    // Eine Sperre, die während des Zyklus entstand, geht vor die Zeiten aus der Verteilung
    const blocked = Math.max(state.phaseBlockedUntil ?? 0, timers?.phaseBlockedUntil ?? 0);
    const timed = { ...state, ...timers, phaseBlockedUntil: blocked || null };
    const next = cycle.settings.dryRun ? applyDecision(timed, decision, cycle.image.ts) : timed;
    this.states.set(decision.consumer, next);
  }

  /** Schutzzeiten der schaltbaren Verbraucher speichern, nur bei einer Änderung */
  persist(consumers: readonly ControlConsumer[]): void {
    const current = new Map<string, ConsumerTimes>();
    for (const consumer of consumers) {
      const state = this.states.get(consumer.node.id);
      if (consumer.kind !== "meter" && state) current.set(consumer.node.id, timesOf(state));
    }
    if (timesKey(current) === timesKey(this.loadedTimes())) return;
    this.store.setConsumerTimes(current, [...current.keys()]);
    this.savedTimes = current;
  }

  /** Neue Nennleistung: Die gelernte gilt nicht mehr */
  forgetLearned(id: string): void {
    const state = this.states.get(id);
    if (state) this.states.set(id, { ...state, learnedPower: null });
  }

  /** Abgebrochener Phasenwechsel: Phasen der Wallbox für `PHASE_BLOCK_MS` sperren */
  blockPhases(id: string): void {
    const state = this.states.get(id);
    if (!state) return;
    this.states.set(id, { ...state, phaseBlockedUntil: this.clock.now() + PHASE_BLOCK_MS });
  }

  /** Laufzustand je Verbraucher für „Halten, solange läuft“ (→ ADR-039) */
  runs({ consumers, image }: Pick<CycleState, "consumers" | "image">): Map<string, RunState> {
    return new Map(
      consumers.map((consumer) => {
        const { id } = consumer.node;
        return [id, runState(consumer, image, this.states.get(id), image.ts)] as const;
      }),
    );
  }

  /**
   * Zustand der geregelten Verbraucher für das Abbild der Strategien; erreichbare Wallboxen mit den
   * Grenzen, mit denen die Verteilung rechnet (`chargerBounds`)
   */
  imageConsumers(cycle: CycleState): ImageConsumer[] {
    const alloc = new Map(allocationConsumers(cycle, this.states).map((c) => [c.id, c]));
    return cycle.consumers.map((consumer) => {
      const bounds = isReachable(consumer, cycle.image) ? alloc.get(consumer.node.id) : undefined;
      return this.imageConsumer(consumer, cycle.image, bounds ? chargerBounds(bounds) : null);
    });
  }

  imageConsumer(
    consumer: ControlConsumer,
    image: ProcessImage,
    charger: ImageCharger | null,
  ): ImageConsumer {
    const { id } = consumer.node;
    return {
      ...{ id, kind: consumer.kind, priority: consumer.priority, mode: consumer.mode },
      on: consumer.kind === "meter" ? null : (this.states.get(id)?.on ?? null),
      power: observationOf(consumer, image).power,
      reachable: isReachable(consumer, image),
      charger,
    };
  }

  private loadedTimes(): Map<string, ConsumerTimes> {
    this.savedTimes ??= this.store.consumerTimes();
    return this.savedTimes;
  }
}

/** Vergleichsschlüssel unabhängig von der Reihenfolge */
function timesKey(times: ReadonlyMap<string, ConsumerTimes>): string {
  return JSON.stringify([...times].sort(([a], [b]) => a.localeCompare(b)));
}
