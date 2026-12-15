// Strategie `plan`: Ladeplan pro Verbraucher (Energie bis zur Deadline). In Netz-Slots `min-power`
// (Wallbox, mit der Ladeleistung) bzw. `force-on` (Schalter); PV-Überschuss lädt die normale Regelung.
// Wird eine Deadline verfehlt, sendet das Addon `strategy-plan.plan.missed`.
import {
  chargerMaxPower,
  consumerOf,
  nodeOf,
  timeOfDay,
  type AddonContext,
  type Directive,
  type ImageConsumer,
  type PlannedSlot,
  type Strategy,
  type StrategyImage,
  type StrategyTargetInput,
} from "@voltgate/sdk/worker";
import { configOf, isRepeating, onceKey, type PlanConfig } from "./config.js";
import { HouseProfile } from "./house.js";
import { planCharge, type ChargePlan } from "./planner.js";
import { isActive, nextOnce, nextRepeat } from "./schedule.js";
import { integrate, PlanStore, type PlanState } from "./store.js";

/** Stand eines Plans (Route `GET /plan/:node`, View) */
export interface PlanStatus extends ChargePlan {
  node: string;
  timezone: string;
  deadline: number;
  active: boolean;
  /** Deadline vorbei und ausgewertet */
  closed: boolean;
  energyWh: number;
  deliveredWh: number;
  /** Ladeleistung [W]; `null`, wenn sie unbekannt ist (dann plant das Addon nicht) */
  powerW: number | null;
}

const NO_PLAN: ChargePlan = { pvWh: 0, gridWh: 0, slots: [] };

export class PlanStrategy implements Strategy {
  readonly store = new PlanStore();
  readonly house = new HouseProfile();
  private readonly statuses = new Map<string, PlanStatus>();

  async evaluate(
    image: StrategyImage,
    targets: StrategyTargetInput[],
    now: number,
    ctx: AddonContext,
  ): Promise<Directive[]> {
    await this.house.refresh(ctx, now, image.timezone);
    const directives: Directive[] = [];
    for (const target of targets) {
      const consumer = consumerOf(image, target.node);
      if (!consumer || consumer.kind === "meter") continue;
      const config = configOf(target.config);
      const directive = await this.evaluateTarget(image, consumer, config, now, ctx);
      if (directive) directives.push(directive);
    }
    await this.store.save(now);
    return directives;
  }

  status(node: string): PlanStatus | null {
    return this.statuses.get(node) ?? null;
  }

  private async evaluateTarget(
    image: StrategyImage,
    consumer: ImageConsumer,
    config: PlanConfig,
    now: number,
    ctx: AddonContext,
  ): Promise<Directive | null> {
    const deadline = this.deadlineOf(consumer.id, config, now, image.timezone);
    if (deadline === null) {
      this.statuses.delete(consumer.id);
      return null;
    }
    const state = await this.track(image, consumer, config, deadline, now, ctx);
    const status = this.statusOf(image, consumer, config, state, now);
    this.statuses.set(consumer.id, status);
    return directiveFor(consumer, status, now);
  }

  /** Wiederholung: nächster gewählter Wochentag; einmalig: die gemerkte Deadline dieses Plans */
  private deadlineOf(node: string, config: PlanConfig, now: number, tz: string): number | null {
    if (config.deadline === null || config.energyWh <= 0) return null;
    if (isRepeating(config)) return nextRepeat(now, config.deadline, config.days, tz);
    const state = this.store.get(node);
    return state?.once === onceKey(config) ? state.deadline : nextOnce(now, config.deadline, tz);
  }

  /** Zählt die Energie im aktiven Fenster; eine abgelaufene Deadline wird einmal ausgewertet */
  private async track(
    image: StrategyImage,
    consumer: ImageConsumer,
    config: PlanConfig,
    deadline: number,
    now: number,
    ctx: AddonContext,
  ): Promise<PlanState> {
    const previous = this.store.get(consumer.id);
    if (previous && !previous.closed && now >= previous.deadline) {
      await close(previous, { image, consumer, config, now, ctx });
    }
    const once = isRepeating(config) ? null : onceKey(config);
    const same = previous?.deadline === deadline && previous.once === once;
    const state = same ? previous : { deadline, wh: 0, last: now, once, closed: false };
    if (!state.closed && isActive(now, deadline)) integrate(state, now, consumer.power ?? 0);
    else state.last = now;
    this.store.set(consumer.id, state);
    return state;
  }

  private statusOf(
    image: StrategyImage,
    consumer: ImageConsumer,
    config: PlanConfig,
    state: PlanState,
    now: number,
  ): PlanStatus {
    const powerW = config.power ?? powerOf(image, consumer);
    const active = !state.closed && isActive(now, state.deadline);
    const missingWh = config.energyWh - state.wh;
    const plan =
      active && powerW !== null ? this.plan(image, state, missingWh, powerW, now) : NO_PLAN;
    const base = { node: consumer.id, timezone: image.timezone, deadline: state.deadline };
    const flags = { active, closed: state.closed };
    const energy = { energyWh: config.energyWh, deliveredWh: Math.round(state.wh), powerW };
    return { ...base, ...flags, ...energy, ...plan };
  }

  private plan(
    image: StrategyImage,
    state: PlanState,
    missingWh: number,
    powerW: number,
    now: number,
  ): ChargePlan {
    return planCharge({
      ...{ now, deadline: state.deadline, missingWh, powerW },
      forecast: image.forecast?.slots ?? [],
      tariff: image.tariff?.slots ?? [],
      house: (ts) => this.house.powerAt(ts),
    });
  }
}

/** Wallbox: Höchstleistung; Schalter: gemessene Leistung, solange er läuft */
function powerOf(image: StrategyImage, consumer: ImageConsumer): number | null {
  if (consumer.kind === "charger") return chargerMaxPower(image, consumer.id);
  return consumer.power !== null && consumer.power > 100 ? consumer.power : null;
}

/** Vorgabe im aktuellen Netz-Slot */
function directiveFor(consumer: ImageConsumer, status: PlanStatus, now: number): Directive | null {
  const slot: PlannedSlot | undefined = status.slots.find((s) => s.start <= now && now < s.end);
  if (!slot || status.powerW === null) return null;
  const deadline = timeOfDay(status.deadline, status.timezone);
  const params = { energy: kwh(status.energyWh), deadline };
  const reason = { key: "strategy-plan.reason.gridSlot", params };
  const [target, until] = [consumer.id, slot.end];
  if (consumer.kind === "switch") return { target, kind: "force-on", until, reason };
  return { target, kind: "min-power", value: Math.round(status.powerW), until, reason };
}

/** Deadline vorbei: restliche Energie bis dahin zählen, bei Rückstand `plan.missed` */
async function close(
  state: PlanState,
  at: {
    image: StrategyImage;
    consumer: ImageConsumer;
    config: PlanConfig;
    now: number;
    ctx: AddonContext;
  },
): Promise<void> {
  integrate(state, at.now, at.consumer.power ?? 0, state.deadline);
  state.closed = true;
  if (state.wh < at.config.energyWh)
    await missed(at.ctx, at.image, at.consumer.id, state, at.config);
}

/** Ereignis `plan.missed`; ein Fehler beim Senden wird geloggt, der Zyklus läuft weiter */
async function missed(
  ctx: AddonContext,
  image: StrategyImage,
  node: string,
  state: PlanState,
  config: PlanConfig,
): Promise<void> {
  const consumer = nodeOf(image, node)?.name ?? node;
  const params = { consumer, energy: kwh(config.energyWh), delivered: kwh(state.wh) };
  const data = { node, deadline: state.deadline, energyWh: config.energyWh, deliveredWh: state.wh };
  try {
    await ctx.events.emit("plan.missed", { key: "strategy-plan.event.missed", params }, data);
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err);
    ctx.logger.warn("plan.missed not sent", { error });
  }
}

function kwh(wh: number): number {
  return Math.round(wh / 100) / 10;
}
