// Strategie `plan`: Ladeplan pro Verbraucher (Energie bis zur Deadline). In Netz-Slots `min-power`
// (Wallbox, mit der Ladeleistung) bzw. `force-on` (Schalter); PV-Überschuss lädt die normale Regelung.
// Wird eine Deadline verfehlt, sendet das Addon `strategy-plan.plan.missed`.
import {
  chargerMaxPower,
  consumerOf,
  LoadProfile,
  nodeOf,
  timeOfDay,
  type AddonContext,
  type Directive,
  type ImageConsumer,
  type LoadProfileOptions,
  type PlannedSlot,
  type Strategy,
  type StrategyImage,
  type StrategyTargetInput,
} from "@voltgate/sdk/worker";
import { configOf, isRepeating, onceKey, type PlanConfig } from "./config.js";
import { planOutlook } from "./outlook.js";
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
  /** Ladeleistung [W]; `null`, wenn sie unbekannt ist, 0, wenn Laden nicht geht (dann kein Plan) */
  powerW: number | null;
  /** Geladene Energie im Planfenster (teils) ohne Messwert geschätzt */
  estimated: boolean;
}

/** Leistung zum Zählen der geladenen Energie und ob sie geschätzt ist */
interface Delivered {
  power: number;
  estimated: boolean;
}

const NO_PLAN: ChargePlan = { pvWh: 0, gridWh: 0, slots: [] };
/** Hausprofil: `home.power` der letzten 7 Tage, gleich gewichtet */
const HOUSE_PROFILE: LoadProfileOptions = { days: 7 };

export class PlanStrategy implements Strategy {
  readonly store = new PlanStore();
  readonly house = new LoadProfile();
  private readonly statuses = new Map<string, PlanStatus>();

  async evaluate(
    image: StrategyImage,
    targets: StrategyTargetInput[],
    now: number,
    ctx: AddonContext,
  ): Promise<Directive[]> {
    await this.house.refresh(ctx, now, image.timezone, HOUSE_PROFILE);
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

  /**
   * Geplante Netz-Zeiten für Popup und Vorschau (siehe outlook.ts), aus der Config des Ziels (auch
   * eines Entwurfs); ändert keinen Stand der Planung, lädt nur bei Bedarf das Hausprofil
   */
  async outlook(target: StrategyTargetInput, image: StrategyImage, now: number, ctx: AddonContext) {
    await this.house.refresh(ctx, now, image.timezone, HOUSE_PROFILE);
    const consumer = consumerOf(image, target.node);
    if (!consumer || consumer.kind === "meter") return null;
    const status = this.previewStatus(image, consumer, configOf(target.config), now);
    return planOutlook(target, image, now, status);
  }

  /**
   * Stand des Plans für eine Config, ohne etwas zu ändern: geladene Energie aus dem Stand nur bei
   * gleicher Deadline und gleichem einmaligem Plan, sonst 0 Wh; `null` ohne Deadline
   */
  previewStatus(
    image: StrategyImage,
    consumer: ImageConsumer,
    config: PlanConfig,
    now: number,
  ): PlanStatus | null {
    const deadline = this.deadlineOf(consumer.id, config, now, image.timezone);
    if (deadline === null) return null;
    const once = isRepeating(config) ? null : onceKey(config);
    const stored = this.store.get(consumer.id);
    const same = stored?.deadline === deadline && stored.once === once;
    const fresh = { deadline, wh: 0, last: now, once, closed: false, estimated: false };
    const state = same ? { ...stored } : fresh;
    const powerW = plannedPower(image, consumer, config);
    return this.statusOf(image, consumer, config, state, now, powerW);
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
    const powerW = plannedPower(image, consumer, config);
    const state = await this.track({ image, consumer, config, now, ctx, powerW }, deadline);
    const status = this.statusOf(image, consumer, config, state, now, powerW);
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

  /**
   * Zählt die Energie im aktiven Fenster (ohne Messwert geschätzt, siehe `deliveredPower`); eine
   * abgelaufene Deadline wird einmal ausgewertet
   */
  private async track(at: TrackInput, deadline: number): Promise<PlanState> {
    const { consumer, config, now } = at;
    const previous = this.store.get(consumer.id);
    if (previous && !previous.closed && now >= previous.deadline) await close(previous, at);
    const once = isRepeating(config) ? null : onceKey(config);
    const same = previous?.deadline === deadline && previous.once === once;
    const fresh = { deadline, wh: 0, last: now, once, closed: false, estimated: false };
    const state = same ? previous : fresh;
    if (!state.closed && isActive(now, deadline)) count(state, now, deliveredPower(at));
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
    powerW: number | null,
  ): PlanStatus {
    const active = !state.closed && isActive(now, state.deadline);
    const missingWh = config.energyWh - state.wh;
    const plan =
      active && powerW !== null ? this.plan(image, state, missingWh, powerW, now) : NO_PLAN;
    const base = { node: consumer.id, timezone: image.timezone, deadline: state.deadline };
    const flags = { active, closed: state.closed, estimated: state.estimated === true };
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

/** Eingaben eines Zyklus für einen Verbraucher */
interface TrackInput {
  image: StrategyImage;
  consumer: ImageConsumer;
  config: PlanConfig;
  now: number;
  ctx: AddonContext;
  /** Ladeleistung aus der Config bzw. dem Abbild (`plannedPower`) */
  powerW: number | null;
}

/**
 * Gemessene Leistung; ohne Messwert die Ladeleistung, solange der Verbraucher laut Regelung an ist
 * (im Schattenbetrieb der virtuelle Zustand). Eine Schätzung liegt eher zu hoch, der Plan endet also
 * eher früher und lädt weniger aus dem Netz.
 */
function deliveredPower({ consumer, powerW }: TrackInput): Delivered {
  if (consumer.power !== null) return { power: consumer.power, estimated: false };
  if (consumer.on !== true) return { power: 0, estimated: false };
  return { power: powerW ?? 0, estimated: true };
}

/** Energie zählen; eine Schätzung markiert den Stand bis zum Ende des Planfensters */
function count(state: PlanState, now: number, delivered: Delivered, until = now): void {
  integrate(state, now, delivered.power, until);
  if (delivered.estimated) state.estimated = true;
}

/**
 * Ladeleistung für den Plan: Angabe der Strategie vor der des Verbrauchers; 0 W, wenn die Regelung
 * die Wallbox nicht laden lässt (Höchstleistung unter der kleinsten Ladeleistung)
 */
function plannedPower(
  image: StrategyImage,
  consumer: ImageConsumer,
  config: PlanConfig,
): number | null {
  const own = powerOf(image, consumer);
  return consumer.kind === "charger" && own === 0 ? 0 : (config.power ?? own);
}

/** Wallbox: Höchstleistung; Schalter: gemessene Leistung, solange er läuft */
function powerOf(image: StrategyImage, consumer: ImageConsumer): number | null {
  if (consumer.kind === "charger") return chargerMaxPower(image, consumer.id);
  return consumer.power !== null && consumer.power > 100 ? consumer.power : null;
}

/** Vorgabe im aktuellen Netz-Slot; ohne Ladeleistung gibt es keine Slots (`planCharge`) */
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
async function close(state: PlanState, at: TrackInput): Promise<void> {
  count(state, at.now, deliveredPower(at), state.deadline);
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
