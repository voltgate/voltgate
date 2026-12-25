// Strategie `socSwitch` („Schalten nach Ladestand“, nur Verbraucher): schaltet den Verbraucher ein,
// wenn der Speicher voll genug ist, und aus, wenn er leerer wird (Hysterese zwischen `onAboveSoc`
// und `offBelowSoc`, siehe thresholds.ts).
import {
  consumerOf,
  valueOf,
  type Directive,
  type Strategy,
  type StrategyImage,
  type StrategyTargetInput,
} from "@voltgate/sdk/worker";
import { DIRECTIVE_TTL_MS, numberOf, stringOf } from "./directive.js";
import { socSwitchOutlook } from "./outlook.js";
import { effectiveOff } from "./thresholds.js";

export class SocSwitchStrategy implements Strategy {
  /** Verbraucher mit Freigabe (Hysterese zwischen `offBelowSoc` und `onAboveSoc`) */
  private readonly released = new Set<string>();

  evaluate(image: StrategyImage, targets: StrategyTargetInput[], now: number): Directive[] {
    const until = now + DIRECTIVE_TTL_MS;
    return targets
      .filter((target) => target.type === "consumer")
      .map((target) => this.consumerDirective(image, target, until))
      .filter((directive): directive is Directive => directive !== null);
  }

  /** Kurzinfo mit den Schwellen für Popup und Vorschau (kein Zeitplan) */
  outlook(target: StrategyTargetInput) {
    return socSwitchOutlook(target);
  }

  private consumerDirective(
    image: StrategyImage,
    target: StrategyTargetInput,
    until: number,
  ): Directive | null {
    const consumer = consumerOf(image, target.node);
    const soc = socOf(image, stringOf(target.config.storage));
    if (!consumer || consumer.kind === "meter" || soc === null) {
      this.released.delete(target.node);
      return null;
    }
    const off = this.latch(target, soc);
    if (off === null) return null;
    const reason = {
      key: "strategy-battery.reason.socAbove",
      params: { soc: Math.round(soc), off },
    };
    return { target: target.node, kind: "force-on", until, reason };
  }

  /**
   * Hysterese: frei ab `onAboveSoc`, bis unter `offBelowSoc` (höchstens `onAboveSoc − 5`, siehe
   * `effectiveOff`); liefert die Ausschaltschwelle oder `null`
   */
  private latch(target: StrategyTargetInput, soc: number): number | null {
    const on = numberOf(target.config.onAboveSoc) ?? 90;
    const off = effectiveOff(on, numberOf(target.config.offBelowSoc) ?? 60);
    if (soc >= on) this.released.add(target.node);
    if (soc < off) this.released.delete(target.node);
    return this.released.has(target.node) ? off : null;
  }
}

/** Ladestand des gewählten Speichers, ohne Auswahl Mittelwert aller Speicher */
export function socOf(image: StrategyImage, storage: string | null): number | null {
  const ids = storage
    ? [storage]
    : image.nodes.filter((node) => node.type === "storage").map((node) => node.id);
  const values = ids
    .map((id) => valueOf(image, id, "battery@1", "soc"))
    .filter((soc): soc is number => soc !== null);
  return values.length === 0 ? null : values.reduce((a, b) => a + b, 0) / values.length;
}
