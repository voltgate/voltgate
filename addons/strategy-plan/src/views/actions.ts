// Slot `consumer.actions`: Kurzinfo des Ladeplans („20 kWh bis 07:00 · voraussichtlich 12 kWh PV,
// 8 kWh Netz ab 02:15“) und Plan-Editor (Formular der Strategie mit Energie, Uhrzeit, Wochentagen)
import type { ConsumerStatus, StrategyTarget } from "@voltgate/sdk/schema";
import { apiErrorText, type ViewContext } from "@voltgate/sdk/view";
import "@voltgate/ui";
import { html, LitElement, nothing } from "lit";
import type { PlanStatus } from "../strategy.js";

export class StrategyPlanActions extends LitElement {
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
  declare plan: PlanStatus | null;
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
      strategy="strategy-plan/plan"
      node=${this.consumer.id}
      ?readonly=${!this.ctx.canSetTarget(this.consumer.id)}
      heading=${this.ctx.t("strategy-plan.strategy.name")}
      @strategy-target=${this.onTarget}
    >
      <p data-testid="plan-summary">${this.summary()}</p>
      ${this.error ? html`<p role="alert">${this.error}</p>` : nothing}
    </voltgate-strategy-target>`;
  }

  private summary(): string {
    const t = this.ctx.t;
    const config = this.target?.config;
    if (!this.target?.enabled || !config) return t("strategy-plan.summary.off");
    const energy = this.number(typeof config.energyKwh === "number" ? config.energyKwh : 0);
    const head = t("strategy-plan.summary.plan", { energy, deadline: String(config.deadline) });
    return [head, this.state(), this.estimated()].filter(Boolean).join(" · ");
  }

  /** Hinweis, solange der Plan läuft und die geladene Energie (teils) geschätzt ist, auch erledigt */
  private estimated(): string {
    const plan = this.plan;
    return plan?.active && plan.estimated ? this.ctx.t("strategy-plan.summary.estimated") : "";
  }

  /** Zweiter Teil: Erwartung, Fortschritt oder warum nichts geplant ist */
  private state(): string {
    const t = this.ctx.t;
    const plan = this.plan;
    if (!plan) return "";
    if (!plan.active) return t(`strategy-plan.summary.${plan.closed ? "closed" : "waiting"}`);
    if (plan.powerW === null) return t("strategy-plan.summary.noPower");
    if (plan.deliveredWh >= plan.energyWh) return t("strategy-plan.summary.done");
    const kwh = (wh: number) => this.number(wh / 1000);
    const expected = t("strategy-plan.summary.expected", {
      pv: kwh(plan.pvWh),
      grid: kwh(plan.gridWh),
    });
    const first = plan.slots[0];
    if (!first) return expected;
    return `${expected} ${t("strategy-plan.summary.gridFrom", { time: this.time(first.start, plan.timezone) })}`;
  }

  private readonly onTarget = (event: Event) => {
    this.target = (event as CustomEvent<StrategyTarget>).detail;
    void this.loadPlan(this.target.node);
  };

  /** Fehlergrenze: Stand des Plans aus der Route des Addons */
  private async loadPlan(node: string): Promise<void> {
    try {
      const result = await this.ctx.api<{ plan: PlanStatus | null }>(`plan/${node}`);
      this.plan = result.plan;
      this.error = "";
    } catch (err) {
      this.error = apiErrorText(this.ctx.t, err);
    }
  }

  private number(value: number): string {
    return value.toLocaleString(this.ctx.locale(), { maximumFractionDigits: 1 });
  }

  private time(ts: number, timeZone: string): string {
    const format = { hour: "2-digit", minute: "2-digit", timeZone } as const;
    return new Intl.DateTimeFormat(this.ctx.locale(), format).format(ts);
  }
}

customElements.define("strategy-plan-actions", StrategyPlanActions);
