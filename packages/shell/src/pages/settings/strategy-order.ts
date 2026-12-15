// Einstellungen → Regelung: Strategien der aktiven Addons; die Reihenfolge ist die Priorität bei
// widersprüchlichen Vorgaben (Drag-and-Drop, nur admin)
import type { StrategyInfo, StrategyList } from "@voltgate/sdk/schema";
import type { ReorderDetail } from "@voltgate/ui";
import { css, html, LitElement, nothing } from "lit";
import { api } from "../../api.js";
import { errorText } from "../../errors.js";
import { StoreController, t } from "../../store.js";
import { pageStyles } from "../../styles.js";

export class StrategyOrder extends LitElement {
  static override properties = {
    strategies: { state: true },
    error: { state: true },
  };
  static override styles = [
    pageStyles,
    css`
      .strategy {
        display: flex;
        flex-wrap: wrap;
        align-items: baseline;
        gap: var(--voltgate-space-2);
      }
    `,
  ];
  declare strategies: StrategyInfo[] | undefined;
  declare error: string;

  constructor() {
    super();
    new StoreController(this);
    this.strategies = undefined;
    this.error = "";
  }

  override connectedCallback(): void {
    super.connectedCallback();
    void this.run(() => api<StrategyList>("/api/v1/strategies"));
  }

  override render() {
    if (!this.strategies) return this.renderError();
    return html`<voltgate-card heading=${t("shell.control.strategies")} data-testid="strategies">
      <div class="stack">
        ${
          this.strategies.length === 0
            ? html`<p class="hint">${t("shell.control.noStrategies")}</p>`
            : this.renderList(this.strategies)
        }
        ${this.renderError()}
      </div>
    </voltgate-card>`;
  }

  private renderList(strategies: StrategyInfo[]) {
    const onReorder = (event: CustomEvent<ReorderDetail>) => {
      const body = { order: event.detail.order };
      void this.run(() => api<StrategyList>("/api/v1/strategies/order", { method: "PUT", body }));
    };
    return html`<p class="hint">${t("shell.control.strategiesHint")}</p>
      <voltgate-sortable-list
        handle-label=${t("shell.control.moveStrategy")}
        .items=${strategies}
        .keyOf=${(strategy: StrategyInfo) => strategy.key}
        .renderItem=${(strategy: StrategyInfo) => this.renderStrategy(strategy)}
        @voltgate-reorder=${onReorder}
      ></voltgate-sortable-list>`;
  }

  /** „1. Strompreis · Strategie Strompreis · 2 Ziele aktiv“ */
  private renderStrategy(strategy: StrategyInfo) {
    const targets = t("shell.control.strategyTargets", { count: strategy.enabledTargets.length });
    return html`<div class="strategy" data-strategy=${strategy.key}>
      <strong>${strategy.priority}. ${t(strategy.name)}</strong>
      <span class="hint">${t(`${strategy.addon}.name`)} · ${targets}</span>
      ${
        strategy.running
          ? nothing
          : html`<voltgate-badge variant="warning"
              >${t("shell.control.strategyStopped")}</voltgate-badge
            >`
      }
    </div>`;
  }

  private renderError() {
    return this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing;
  }

  /** Fehlergrenze: Liste laden bzw. Reihenfolge speichern */
  private async run(request: () => Promise<StrategyList>): Promise<void> {
    try {
      this.strategies = (await request()).strategies;
      this.error = "";
    } catch (err) {
      this.error = errorText(err);
    }
  }
}

customElements.define("voltgate-strategy-order", StrategyOrder);
