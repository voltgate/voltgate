// Strategie `battery`: Speicher halten bzw. aus dem Netz laden; Verbraucher nach Ladestand freigeben.
// Ohne Vorgabe setzt der Core den Speicher nach 60 s auf `normal`. Netzladen mit Hysterese: Start
// erst `REARM_SOC` unter dem Ziel, damit der Speicher nicht ständig umschaltet.
import {
  consumerOf,
  nodeOf,
  readingOf,
  slotAt,
  valueOf,
  type Directive,
  type ImageConsumer,
  type SettingValues,
  type Strategy,
  type StrategyImage,
  type StrategyTargetInput,
} from "@voltgate/sdk/worker";
import { batteryOutlook } from "./outlook.js";
import { effectiveOff } from "./thresholds.js";

/** Vorgaben gelten eine Minute; jeder Zyklus erneuert sie */
export const DIRECTIVE_TTL_MS = 60_000;
/** Darüber zählt ein Verbraucher ohne Ladestatus als laufend */
export const RUNNING_POWER_W = 100;
/** Netzladen beginnt erst so viele Prozentpunkte unter dem Ziel (Hysterese) */
export const REARM_SOC = 3;

export class BatteryStrategy implements Strategy {
  /** Verbraucher mit Freigabe (Hysterese zwischen `offBelowSoc` und `onAboveSoc`) */
  private readonly released = new Set<string>();
  /** Speicher, die gerade aus dem Netz laden (bis `targetSoc`) */
  private readonly charging = new Set<string>();

  evaluate(image: StrategyImage, targets: StrategyTargetInput[], now: number): Directive[] {
    const until = now + DIRECTIVE_TTL_MS;
    return targets
      .map((target) =>
        target.type === "storage"
          ? this.storageDirective(image, target, until)
          : this.consumerDirective(image, target, until),
      )
      .filter((directive): directive is Directive => directive !== null);
  }

  /** Geplante Zeiten für das Popup der Übersicht (siehe outlook.ts) */
  outlook(target: StrategyTargetInput, image: StrategyImage, now: number) {
    return batteryOutlook(target, image, now);
  }

  /** `hold`, solange ein Verbraucher aus `holdWhile` läuft; sonst `charge` unter der Preisgrenze */
  private storageDirective(
    image: StrategyImage,
    target: StrategyTargetInput,
    until: number,
  ): Directive | null {
    const holdWhile = Array.isArray(target.config.holdWhile) ? target.config.holdWhile : [];
    const running = holdWhile
      .map((id) => consumerOf(image, String(id)))
      .find((consumer) => consumer !== undefined && isRunning(image, consumer));
    if (running) {
      this.charging.delete(target.node);
      const name = nodeOf(image, running.id)?.name ?? running.id;
      const reason = { key: "strategy-battery.reason.hold", params: { consumer: name } };
      return { target: target.node, kind: "battery-mode", value: "hold", until, reason };
    }
    return this.gridCharge(image, target, until);
  }

  /** Netzladen: Start unter `targetSoc − REARM_SOC`, Ende bei `targetSoc` oder ohne günstigen Preis */
  private gridCharge(
    image: StrategyImage,
    target: StrategyTargetInput,
    until: number,
  ): Directive | null {
    const limit = numberOf(target.config.priceLimit);
    const goal = numberOf(target.config.targetSoc) ?? 80;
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

/** Wallbox: Status `charging`; sonst Leistung über 100 W bzw. eingeschaltet ohne Messwert */
export function isRunning(image: StrategyImage, consumer: ImageConsumer): boolean {
  const status = readingOf(image, consumer.id, "charger@1", "status");
  if (consumer.kind === "charger" && status?.quality === "good") return status.value === "charging";
  if (consumer.power !== null) return consumer.power > RUNNING_POWER_W;
  return consumer.on === true;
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

function numberOf(value: SettingValues[string] | undefined): number | null {
  return typeof value === "number" ? value : null;
}

function stringOf(value: SettingValues[string] | undefined): string | null {
  return typeof value === "string" && value !== "" ? value : null;
}
