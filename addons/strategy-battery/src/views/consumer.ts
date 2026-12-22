// Slot `consumer.actions`: „An ab 90 %, aus unter 60 %“ (wirksame Schwelle) und Formular
import type { ConsumerStatus, StrategyTarget } from "@voltgate/sdk/schema";
import { effectiveOff } from "../thresholds.js";
import { BatteryTargetView } from "./base.js";

export class StrategyBatteryConsumer extends BatteryTargetView {
  static override properties = { ...BatteryTargetView.properties, consumer: { attribute: false } };
  declare consumer: ConsumerStatus | undefined;

  protected nodeId(): string | null {
    return this.consumer && this.consumer.kind !== "meter" ? this.consumer.id : null;
  }

  protected parts(config: StrategyTarget["config"]): string[] {
    const on = Number(config.onAboveSoc ?? 90);
    const off = effectiveOff(on, Number(config.offBelowSoc ?? 60));
    return [this.ctx.t("strategy-battery.summary.soc", { on, off })];
  }
}

customElements.define("strategy-battery-consumer", StrategyBatteryConsumer);
