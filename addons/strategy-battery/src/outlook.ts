// Ausblick der Strategie `battery` für Popup und Vorschau: beim Speicher die Slots des Tarifs unter
// der Preisgrenze als Netzladen, solange der Ladestand unter dem Ziel liegt, dazu als Kurzinfo
// Netzladen und Halten; beim Verbraucher nur die Schwellen des Ladestands (kein Zeitplan).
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
  return { slots: chargeSlots(image, target, now), note: storageNote(image, target.config) };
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

/** „Netzladen unter 15 ct bis 80 % · hält, solange Wallbox läuft“; ohne beides `null` */
function storageNote(image: StrategyImage, config: SettingValues): Reason | null {
  const limit = numberOf(config.priceLimit);
  const charge = limit === null ? null : { limit, goal: numberOf(config.targetSoc) ?? 80 };
  const consumer = holdNames(image, config);
  if (charge && consumer) return { key: `${NS}.chargeHold`, params: { ...charge, consumer } };
  if (charge) return { key: `${NS}.charge`, params: charge };
  return consumer ? { key: `${NS}.hold`, params: { consumer } } : null;
}

/** Namen der Verbraucher aus `holdWhile`; ohne Eintrag `null` */
function holdNames(image: StrategyImage, config: SettingValues): string | null {
  const ids = Array.isArray(config.holdWhile) ? config.holdWhile.map(String) : [];
  if (ids.length === 0) return null;
  return ids.map((id) => nodeOf(image, id)?.name ?? id).join(", ");
}

function numberOf(value: SettingValues[string] | undefined): number | null {
  return typeof value === "number" ? value : null;
}
