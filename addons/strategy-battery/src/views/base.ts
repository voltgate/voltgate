// Gemeinsame Hülle der Views: Formular der Strategie Batterie für einen Knoten mit Kurzinfo
import type { StrategyTarget } from "@voltgate/sdk/schema";
import type { ViewContext } from "@voltgate/sdk/view";
import type { NodeOption, VoltgateStrategyTarget } from "@voltgate/ui";
import "@voltgate/ui";
import { html, LitElement, nothing } from "lit";

export abstract class BatteryTargetView extends LitElement {
  static override properties = {
    ctx: { attribute: false },
    target: { state: true },
    nodes: { state: true },
  };
  declare ctx: ViewContext;
  declare target: StrategyTarget | undefined;
  declare nodes: NodeOption[];

  constructor() {
    super();
    this.target = undefined;
    this.nodes = [];
  }

  /** Knoten, für den das Formular gilt; `null` blendet die View aus */
  protected abstract nodeId(): string | null;
  /** Teile der Kurzinfo bei aktivem Ziel */
  protected abstract parts(config: StrategyTarget["config"]): string[];

  override render() {
    const node = this.nodeId();
    if (node === null) return nothing;
    return html`<voltgate-strategy-target
      .ctx=${this.ctx}
      strategy="strategy-battery/battery"
      node=${node}
      ?readonly=${!this.ctx.canSetTarget(node)}
      heading=${this.ctx.t("strategy-battery.strategy.name")}
      @strategy-target=${this.onTarget}
    >
      <p data-testid="battery-summary">${this.summary()}</p>
    </voltgate-strategy-target>`;
  }

  private summary(): string {
    const t = this.ctx.t;
    if (!this.target?.enabled) return t("strategy-battery.summary.off");
    const parts = this.parts(this.target.config);
    return parts.length > 0 ? parts.join(" · ") : t("strategy-battery.summary.none");
  }

  protected nameOf(id: string): string {
    return this.nodes.find((node) => node.value === id)?.label ?? id;
  }

  private readonly onTarget = (event: Event) => {
    this.target = (event as CustomEvent<StrategyTarget>).detail;
    this.nodes = (event.currentTarget as VoltgateStrategyTarget).nodes;
  };
}
