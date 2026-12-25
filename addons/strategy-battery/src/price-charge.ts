// Strategie `battery` („Netzladen nach Preis“, nur Speicher): lädt aus dem Netz, solange der Strom
// günstiger ist als die Preisgrenze, bis zum Ziel-Ladestand. Hysterese: Start erst `REARM_SOC` unter
// dem Ziel, damit der Speicher nicht ständig umschaltet. Ohne Netzladen keine Vorgabe; dann setzt
// der Core den Speicher auf `normal` bzw. hält ihn nach „Halten, solange läuft“ am Speicher.
import {
  slotAt,
  valueOf,
  type Directive,
  type Strategy,
  type StrategyImage,
  type StrategyTargetInput,
} from "@voltgate/sdk/worker";
import { DIRECTIVE_TTL_MS, numberOf, TARGET_SOC_DEFAULT } from "./directive.js";
import { priceChargeOutlook } from "./outlook.js";

/** Netzladen beginnt erst so viele Prozentpunkte unter dem Ziel (Hysterese) */
export const REARM_SOC = 3;

export class PriceChargeStrategy implements Strategy {
  /** Speicher, die gerade aus dem Netz laden (bis `targetSoc`) */
  private readonly charging = new Set<string>();

  evaluate(image: StrategyImage, targets: StrategyTargetInput[], now: number): Directive[] {
    const until = now + DIRECTIVE_TTL_MS;
    return targets
      .filter((target) => target.type === "storage")
      .map((target) => this.gridCharge(image, target, until))
      .filter((directive): directive is Directive => directive !== null);
  }

  /** Geplante Zeiten für Popup und Vorschau (siehe outlook.ts) */
  outlook(target: StrategyTargetInput, image: StrategyImage, now: number) {
    return priceChargeOutlook(target, image, now);
  }

  /** Netzladen: Start unter `targetSoc − REARM_SOC`, Ende bei `targetSoc` oder ohne günstigen Preis */
  private gridCharge(
    image: StrategyImage,
    target: StrategyTargetInput,
    until: number,
  ): Directive | null {
    const limit = numberOf(target.config.priceLimit);
    const goal = numberOf(target.config.targetSoc) ?? TARGET_SOC_DEFAULT;
    const price = image.tariff ? slotAt(image.tariff.slots, image.ts)?.value : undefined;
    const soc = valueOf(image, target.node, "battery@1", "soc");
    const cheap = limit !== null && price !== undefined && price < limit;
    const start = this.charging.has(target.node) ? goal : goal - REARM_SOC;
    if (!cheap || soc === null || soc >= start) {
      this.charging.delete(target.node);
      return null;
    }
    this.charging.add(target.node);
    const params = { price: Math.round(price * 10) / 10, soc: Math.round(soc), target: goal };
    const reason = { key: "strategy-battery.reason.gridCharge", params };
    return { target: target.node, kind: "battery-mode", value: "charge", until, reason };
  }
}
