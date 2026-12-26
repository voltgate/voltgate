// Ausblick der Strategie `tariff` für Popup und Vorschau: die geplanten Sollzeit-Viertelstunden und
// die Slots des Tarifs unter der Preisgrenze, als `force-on` (Schalter) bzw. `min-power` (Wallbox)
// wie die Vorgaben; Überlappungen legt der Core zusammen. Dazu die Kurzinfo „Unter 22 ct · 2 h
// täglich bis 06:00“ und als Deadline das Ende des Sollzeit-Fensters.
import {
  chargerMaxPower,
  chargerMinPower,
  consumerOf,
  timeOfDay,
  type OutlookSlot,
  type Reason,
  type StrategyImage,
  type StrategyOutlook,
  type StrategyTargetInput,
} from "@voltgate/sdk/worker";
import type { RuntimePlan, TariffConfig } from "./tariff.js";

const NS = "strategy-tariff.outlook";

export function tariffOutlook(
  target: StrategyTargetInput,
  image: StrategyImage,
  now: number,
  inputs: { config: TariffConfig; plan: RuntimePlan | null },
): StrategyOutlook | null {
  const consumer = consumerOf(image, target.node);
  if (!consumer || consumer.kind === "meter") return null;
  const { config, plan } = inputs;
  const shape = slotShape(image, consumer.kind, target.node);
  const times = [...plannedTimes(plan, config), ...cheapTimes(image, config)];
  const slots = shape ? times.filter((t) => t.end > now).map((t) => ({ ...t, ...shape })) : [];
  return { slots, note: summaryNote(config, plan), deadline: plan?.window.end ?? null };
}

/** Kurzinfo aus Preisgrenze und Sollzeit; ohne beides `null` */
function summaryNote(config: TariffConfig, plan: RuntimePlan | null): Reason | null {
  const limit = config.priceLimit;
  const hours = plan && { hours: config.dailyHours, deadline: deadlineOf(plan) };
  if (limit !== null && hours) return { key: `${NS}.both`, params: { limit, ...hours } };
  if (hours) return { key: `${NS}.hours`, params: hours };
  return limit === null ? null : { key: `${NS}.limit`, params: { limit } };
}

/** Uhrzeit „Fertig bis“ in der Zeitzone der Anlage */
function deadlineOf(plan: RuntimePlan): string {
  return timeOfDay(plan.window.end, plan.timezone);
}

/**
 * Mindestleistung einer Wallbox [W] für Vorgaben und Zeiten; `null`, wenn sie unbekannt ist oder die
 * Regelung die Wallbox nicht laden lässt (Höchstleistung 0 W)
 */
export function chargerFloor(image: StrategyImage, node: string): number | null {
  return chargerMaxPower(image, node) === 0 ? null : chargerMinPower(image, node);
}

/** Art und Wert wie in `onDirective`; Wallbox ohne Mindestleistung (`chargerFloor`): keine Slots */
function slotShape(
  image: StrategyImage,
  kind: "switch" | "charger",
  node: string,
): Pick<OutlookSlot, "kind" | "value"> | null {
  if (kind === "switch") return { kind: "force-on" };
  const value = chargerFloor(image, node);
  return value === null ? null : { kind: "min-power", value };
}

/** Sollzeit-Viertelstunden aus dem Plan des letzten Zyklus */
function plannedTimes(plan: RuntimePlan | null, config: TariffConfig) {
  if (!plan || config.dailyHours <= 0) return [];
  return plan.slots.map(({ start, end }) => ({ start, end }));
}

/** Slots des Tarifs unter der Preisgrenze */
function cheapTimes(image: StrategyImage, config: TariffConfig) {
  const limit = config.priceLimit;
  if (limit === null || !image.tariff) return [];
  return image.tariff.slots
    .filter((slot) => slot.value < limit)
    .map(({ start, end }) => ({ start, end }));
}
