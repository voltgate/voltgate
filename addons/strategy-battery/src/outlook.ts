// Ausblick der Strategie `battery` für das Popup der Übersicht: beim Speicher die Slots des Tarifs
// unter der Preisgrenze als Netzladen, solange der Ladestand unter dem Ziel liegt, dazu der Hinweis
// zum Halten; beim Verbraucher nur die Schwellen des Ladestands (kein Zeitplan).
import {
  nodeOf,
  valueOf,
  type Reason,
  type SettingValues,
  type StrategyImage,
  type StrategyOutlook,
  type StrategyTargetInput,
} from "@voltgate/sdk/worker";
import { effectiveOff } from "./thresholds.js";

const NS = "strategy-battery.outlook";

export function batteryOutlook(
  target: StrategyTargetInput,
  image: StrategyImage,
  now: number,
): StrategyOutlook {
  if (target.type === "consumer") return { slots: [], note: socNote(target.config) };
  return { slots: chargeSlots(image, target, now), note: holdNote(image, target.config) };
}

/** „An ab 90 %, aus unter 60 %“ mit der wirksamen Ausschaltschwelle */
function socNote(config: SettingValues): Reason {
  const on = numberOf(config.onAboveSoc) ?? 90;
  const off = effectiveOff(on, numberOf(config.offBelowSoc) ?? 60);
  return { key: `${NS}.soc`, params: { on, off } };
}

/** Günstige Slots bis zum Ziel-Ladestand (Hysterese und Halten entscheidet der Zyklus) */
function chargeSlots(image: StrategyImage, target: StrategyTargetInput, now: number) {
  const limit = numberOf(target.config.priceLimit);
  const goal = numberOf(target.config.targetSoc) ?? 80;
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

/** „Hält, solange Wallbox läuft“ mit den Namen aus `holdWhile` */
function holdNote(image: StrategyImage, config: SettingValues): Reason | null {
  const ids = Array.isArray(config.holdWhile) ? config.holdWhile.map(String) : [];
  if (ids.length === 0) return null;
  const names = ids.map((id) => nodeOf(image, id)?.name ?? id).join(", ");
  return { key: `${NS}.hold`, params: { consumer: names } };
}

function numberOf(value: SettingValues[string] | undefined): number | null {
  return typeof value === "number" ? value : null;
}
