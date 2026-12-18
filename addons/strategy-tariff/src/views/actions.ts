// Slot `consumer.actions`: Kurzinfo („Preisgrenze 15 ct · Sollzeiten 2 h bis 18:00“), Stand der
// Sollzeiten und Formular der Strategie Strompreis
import type { ConsumerStatus, StrategyTarget } from "@voltgate/sdk/schema";
import { apiErrorText, type ViewContext } from "@voltgate/sdk/view";
import "@voltgate/ui";
import { html, LitElement, nothing } from "lit";
import type { RuntimePlan } from "../tariff.js";

const HOUR_MS = 3_600_000;

export class StrategyTariffActions extends LitElement {
  static override properties = {
    ctx: { attribute: false },
    consumer: { attribute: false },
    target: { state: true },
    plan: { state: true },
    error: { state: true },
  };
  declare ctx: ViewContext;
  declare consumer: ConsumerStatus | undefined;
  declare target: StrategyTarget | undefined;
  declare plan: RuntimePlan | null;
  declare error: string;

  constructor() {
    super();
    this.consumer = undefined;
    this.target = undefined;
    this.plan = null;
    this.error = "";
  }

  override render() {
    if (!this.consumer || this.consumer.kind === "meter") return nothing;
    return html`<voltgate-strategy-target
      .ctx=${this.ctx}
      strategy="strategy-tariff/tariff"
      node=${this.consumer.id}
      ?readonly=${!this.ctx.canSetTarget(this.consumer.id)}
      heading=${this.ctx.t("strategy-tariff.strategy.name")}
      @strategy-target=${this.onTarget}
    >
      <p data-testid="tariff-summary">${this.summary()}</p>
      ${this.renderPlan()} ${this.error ? html`<p role="alert">${this.error}</p>` : nothing}
    </voltgate-strategy-target>`;
  }

  private summary(): string {
    const t = this.ctx.t;
    if (!this.target?.enabled) return t("strategy-tariff.summary.off");
    const { priceLimit, dailyHours, deadline } = this.target.config;
    const parts: string[] = [];
    if (typeof priceLimit === "number") {
      parts.push(t("strategy-tariff.summary.price", { limit: this.number(priceLimit) }));
    }
    if (typeof dailyHours === "number" && dailyHours > 0) {
      const params = { hours: this.number(dailyHours), deadline: String(deadline) };
      parts.push(t("strategy-tariff.summary.hours", params));
    }
    return parts.length > 0 ? parts.join(" · ") : t("strategy-tariff.summary.none");
  }

  /** „Gelaufen 0,5 von 2 h · Nächste geplante Viertelstunde 03:00“ */
  private renderPlan() {
    const plan = this.plan;
    if (!this.target?.enabled || !plan || plan.requiredMs === 0) return nothing;
    const t = this.ctx.t;
    const done = this.number(plan.runtimeMs / HOUR_MS);
    const required = this.number(plan.requiredMs / HOUR_MS);
    const next = plan.slots[0];
    const nextText = next
      ? t("strategy-tariff.summary.next", { time: this.time(next.start, plan.timezone) })
      : t("strategy-tariff.summary.done");
    return html`<p data-testid="tariff-plan">
      ${t("strategy-tariff.summary.progress", { done, required })} · ${nextText}
    </p>`;
  }

  private readonly onTarget = (event: Event) => {
    this.target = (event as CustomEvent<StrategyTarget>).detail;
    void this.loadPlan(this.target.node);
  };

  /** Fehlergrenze: Stand der Sollzeiten aus der Route des Addons */
  private async loadPlan(node: string): Promise<void> {
    try {
      const result = await this.ctx.api<{ plan: RuntimePlan | null }>(`plan/${node}`);
      this.plan = result.plan;
      this.error = "";
    } catch (err) {
      this.error = apiErrorText(this.ctx.t, err);
    }
  }

  private number(value: number): string {
    return value.toLocaleString(this.ctx.locale(), { maximumFractionDigits: 2 });
  }

  private time(ts: number, timeZone: string): string {
    const format = { hour: "2-digit", minute: "2-digit", timeZone } as const;
    return new Intl.DateTimeFormat(this.ctx.locale(), format).format(ts);
  }
}

customElements.define("strategy-tariff-actions", StrategyTariffActions);
