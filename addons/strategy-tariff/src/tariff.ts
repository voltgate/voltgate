// Strategie `tariff`: Preisgrenze und Sollzeiten pro Verbraucher
import {
  consumerOf,
  parseTimeOfDay,
  slotAt,
  type Directive,
  type ImageConsumer,
  type Reason,
  type SettingValues,
  type Strategy,
  type StrategyImage,
  type StrategyTargetInput,
} from "@voltgate/sdk/worker";
import type { PlannedSlot } from "@voltgate/sdk/worker";
import { chargerFloor, tariffOutlook } from "./outlook.js";
import { deadlineWindow, planSlots, type Window } from "./plan.js";
import { RuntimeTracker } from "./runtime.js";

const HOUR_MS = 3_600_000;

export interface TariffConfig {
  priceLimit: number | null;
  dailyHours: number;
  /** Minuten nach Mitternacht */
  deadline: number | null;
  standbyPower: number;
}

/** Stand der Sollzeiten eines Verbrauchers (Route `GET /plan/:node`) */
export interface RuntimePlan {
  node: string;
  timezone: string;
  window: Window;
  runtimeMs: number;
  requiredMs: number;
  slots: PlannedSlot[];
}

export function configOf(values: SettingValues): TariffConfig {
  const number = (value: unknown) => (typeof value === "number" ? value : null);
  return {
    priceLimit: number(values.priceLimit),
    dailyHours: number(values.dailyHours) ?? 0,
    deadline: typeof values.deadline === "string" ? parseTimeOfDay(values.deadline) : null,
    standbyPower: number(values.standbyPower) ?? 50,
  };
}

export class TariffStrategy implements Strategy {
  readonly runtime = new RuntimeTracker();
  private readonly plans = new Map<string, RuntimePlan>();

  async evaluate(image: StrategyImage, targets: StrategyTargetInput[], now: number) {
    const directives: Directive[] = [];
    for (const target of targets) {
      const consumer = consumerOf(image, target.node);
      if (!consumer || consumer.kind === "meter") continue;
      const directive = this.evaluateTarget(image, consumer, configOf(target.config), now);
      if (directive) directives.push(directive);
    }
    await this.runtime.save(now);
    return directives;
  }

  plan(node: string): RuntimePlan | null {
    return this.plans.get(node) ?? null;
  }

  /**
   * Geplante Zeiten für Popup und Vorschau (siehe outlook.ts): Sollzeiten frisch aus der Config des
   * Ziels (auch eines Entwurfs) mit der bisherigen Laufzeit, ohne Stand zu ändern
   */
  outlook(target: StrategyTargetInput, image: StrategyImage, now: number) {
    const config = configOf(target.config);
    const plan = this.previewPlan(image, target.node, config, now);
    return tariffOutlook(target, image, now, { config, plan });
  }

  private previewPlan(
    image: StrategyImage,
    node: string,
    config: TariffConfig,
    now: number,
  ): RuntimePlan | null {
    if (config.dailyHours <= 0 || config.deadline === null) return null;
    const window = deadlineWindow(now, config.deadline, image.timezone);
    const runtimeMs = this.runtime.peek(node, window.start, now);
    return runtimePlan({ image, node, config, now, window, runtimeMs });
  }

  private evaluateTarget(
    image: StrategyImage,
    consumer: ImageConsumer,
    config: TariffConfig,
    now: number,
  ): Directive | null {
    const slotDirective = this.targetHours(image, consumer, config, now);
    return priceDirective(image, consumer, config, now) ?? slotDirective;
  }

  /** Sollzeiten: `force-on` in den günstigsten Viertelstunden bis zur Deadline */
  private targetHours(
    image: StrategyImage,
    consumer: ImageConsumer,
    config: TariffConfig,
    now: number,
  ): Directive | null {
    if (config.dailyHours <= 0 || config.deadline === null) return this.forget(consumer.id);
    const plan = this.planFor(image, consumer, config, now);
    const current = plan.slots.find((slot) => slot.start <= now && now < slot.end);
    if (!current) return null;
    const deadline = formatDeadline(config.deadline);
    const reason: Reason =
      current.price === null
        ? { key: "strategy-tariff.reason.dueSlot", params: { deadline } }
        : { key: "strategy-tariff.reason.cheapSlot", params: { price: round(current.price) } };
    return onDirective(image, consumer, current.end, reason);
  }

  private planFor(
    image: StrategyImage,
    consumer: ImageConsumer,
    config: TariffConfig,
    now: number,
  ): RuntimePlan {
    const window = deadlineWindow(now, config.deadline ?? 0, image.timezone);
    const running = isRunning(consumer, config);
    const runtimeMs = this.runtime.track(consumer.id, window.start, now, running);
    const plan = runtimePlan({ image, node: consumer.id, config, now, window, runtimeMs });
    this.plans.set(consumer.id, plan);
    return plan;
  }

  private forget(node: string): null {
    this.plans.delete(node);
    return null;
  }
}

/** Eingaben der Sollzeiten eines Verbrauchers */
interface PlanInput {
  image: StrategyImage;
  node: string;
  config: TariffConfig;
  now: number;
  window: Window;
  /** Laufzeit im Fenster bisher */
  runtimeMs: number;
}

/** Sollzeiten: günstigste Viertelstunden für die fehlende Laufzeit bis zum Ende des Fensters (rein) */
export function runtimePlan(input: PlanInput): RuntimePlan {
  const { image, node, config, now, window, runtimeMs } = input;
  const requiredMs = config.dailyHours * HOUR_MS;
  const slots = planSlots(now, window.end, requiredMs - runtimeMs, image.tariff?.slots ?? []);
  return { node, timezone: image.timezone, window, runtimeMs, requiredMs, slots };
}

/** Leistung über `standbyPower`; ohne Messwert zählt der Schaltzustand */
function isRunning(consumer: ImageConsumer, config: TariffConfig): boolean {
  return consumer.power === null ? consumer.on === true : consumer.power > config.standbyPower;
}

/** Preisgrenze: solange der aktuelle Preis darunter liegt, bis zum Ende des Slots */
function priceDirective(
  image: StrategyImage,
  consumer: ImageConsumer,
  config: TariffConfig,
  now: number,
): Directive | null {
  if (config.priceLimit === null || !image.tariff) return null;
  const slot = slotAt(image.tariff.slots, now);
  if (!slot || slot.value >= config.priceLimit) return null;
  const params = { price: round(slot.value), limit: config.priceLimit };
  return onDirective(image, consumer, slot.end, {
    key: "strategy-tariff.reason.priceBelow",
    params,
  });
}

/** Schalter: `force-on`; Wallbox: `min-power` mit der Mindestleistung, sonst keine Vorgabe */
function onDirective(
  image: StrategyImage,
  consumer: ImageConsumer,
  until: number,
  reason: Reason,
): Directive | null {
  const target = consumer.id;
  if (consumer.kind === "switch") return { target, kind: "force-on", until, reason };
  const value = chargerFloor(image, target);
  return value === null ? null : { target, kind: "min-power", value, until, reason };
}

function formatDeadline(minutes: number): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
}

function round(price: number): number {
  return Math.round(price * 10) / 10;
}
