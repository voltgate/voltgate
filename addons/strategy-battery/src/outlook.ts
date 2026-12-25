// Ausblick für Popup und Vorschau: „Netzladen nach Preis“ zeigt die Slots des Tarifs unter der
// Preisgrenze als Netzladen, solange der Ladestand unter dem Ziel liegt, dazu die Kurzinfo;
// „Schalten nach Ladestand“ nur die Schwellen (kein Zeitplan).
import {
  valueOf,
  type Reason,
  type SettingValues,
  type StrategyImage,
  type StrategyOutlook,
  type StrategyTargetInput,
} from "@voltgate/sdk/worker";
import { numberOf, TARGET_SOC_DEFAULT } from "./directive.js";
import { effectiveOff } from "./thresholds.js";

const NS = "strategy-battery.outlook";

export function priceChargeOutlook(
  target: StrategyTargetInput,
  image: StrategyImage,
  now: number,
): StrategyOutlook {
  return { slots: chargeSlots(image, target, now), note: chargeNote(target.config) };
}

export function socSwitchOutlook(target: StrategyTargetInput): StrategyOutlook {
  return { slots: [], note: socNote(target.config) };
}

/** „An ab 90 %, aus unter 60 %“ mit der wirksamen Ausschaltschwelle */
function socNote(config: SettingValues): Reason {
  const on = numberOf(config.onAboveSoc) ?? 90;
  const off = effectiveOff(on, numberOf(config.offBelowSoc) ?? 60);
  return { key: `${NS}.soc`, params: { on, off } };
}

/** Günstige Slots bis zum Ziel-Ladestand (die Hysterese entscheidet der Zyklus) */
function chargeSlots(image: StrategyImage, target: StrategyTargetInput, now: number) {
  const limit = numberOf(target.config.priceLimit);
  const goal = numberOf(target.config.targetSoc) ?? TARGET_SOC_DEFAULT;
  const soc = valueOf(image, target.node, "battery@1", "soc");
  if (limit === null || !image.tariff || soc === null || soc >= goal) return [];
  return image.tariff.slots
    .filter((slot) => slot.value < limit && slot.end > now)
    .map(({ start, end }) => ({
      start,
      end,
      kind: "battery-mode" as const,
      value: "charge" as const,
    }));
}

/** „Netzladen unter 15 ct bis 80 %“; ohne Preisgrenze `null` */
function chargeNote(config: SettingValues): Reason | null {
  const limit = numberOf(config.priceLimit);
  if (limit === null) return null;
  const goal = numberOf(config.targetSoc) ?? TARGET_SOC_DEFAULT;
  return { key: `${NS}.charge`, params: { limit, goal } };
}
