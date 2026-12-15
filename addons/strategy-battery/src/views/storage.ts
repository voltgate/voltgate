// Slot `storage.actions`: „Halten bei Wallbox · Netzladen unter 10 ct bis 80 %“ und Formular
import type { SiteNode, StrategyTarget } from "@voltgate/sdk/schema";
import { BatteryTargetView } from "./base.js";

export class StrategyBatteryStorage extends BatteryTargetView {
  static override properties = { ...BatteryTargetView.properties, storage: { attribute: false } };
  declare storage: SiteNode | undefined;

  protected nodeId(): string | null {
    return this.storage?.type === "storage" ? this.storage.id : null;
  }

  protected parts(config: StrategyTarget["config"]): string[] {
    const t = this.ctx.t;
    const parts: string[] = [];
    const holdWhile = Array.isArray(config.holdWhile) ? config.holdWhile : [];
    if (holdWhile.length > 0) {
      const names = holdWhile.map((id) => this.nameOf(String(id))).join(", ");
      parts.push(t("strategy-battery.summary.hold", { names }));
    }
    if (typeof config.priceLimit === "number") {
      const target = Number(config.targetSoc ?? 80);
      parts.push(t("strategy-battery.summary.charge", { limit: config.priceLimit, target }));
    }
    return parts;
  }
}

customElements.define("strategy-battery-storage", StrategyBatteryStorage);
