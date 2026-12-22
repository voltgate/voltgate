// Ausblick der Strategie `tariff` für das Popup der Übersicht: die geplanten Sollzeit-Viertelstunden
// und die Slots des Tarifs unter der Preisgrenze, als `force-on` (Schalter) bzw. `min-power`
// (Wallbox) wie die Vorgaben; Überlappungen legt der Core zusammen.
import {
  chargerMinPower,
  consumerOf,
  type OutlookSlot,
  type StrategyImage,
  type StrategyOutlook,
  type StrategyTargetInput,
} from "@voltgate/sdk/worker";
import type { RuntimePlan, TariffConfig } from "./tariff.js";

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
  const limit = config.priceLimit;
  const note = limit === null ? null : { key: "strategy-tariff.outlook.limit", params: { limit } };
  return { slots, note };
}

/** Art und Wert wie in `onDirective`; Wallbox ohne bekannte Mindestleistung: keine Slots */
function slotShape(
  image: StrategyImage,
  kind: "switch" | "charger",
  node: string,
): Pick<OutlookSlot, "kind" | "value"> | null {
  if (kind === "switch") return { kind: "force-on" };
  const value = chargerMinPower(image, node);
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
