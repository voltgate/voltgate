// Seite „Historie“: Zeitraum (Tag, Woche, Monat, Jahr) wählen und blättern; darunter das
// Tagesdiagramm (nur beim Tag), die Energie als Balken und die Sitzungen der Verbraucher
import type { ConsumerList, EnergyReport, Period } from "@voltgate/sdk/schema";
import { apiErrorText, LiveController, type ViewContext } from "@voltgate/sdk/view";
import { html, LitElement, nothing } from "lit";
import "../day.js";
import "../energy.js";
import { PERIODS, periodTitle, shiftDate } from "../model.js";
import "../sessions.js";
import { historyStyles } from "../styles.js";

export class HistoryPage extends LitElement {
  static override properties = {
    ctx: { attribute: false },
    period: { state: true },
    date: { state: true },
    report: { state: true },
    error: { state: true },
  };
  static override styles = historyStyles;
  declare ctx: ViewContext;
  declare period: Period;
  /** `null`: heute (laut Core) */
  declare date: string | null;
  declare report: EnergyReport | null;
  declare error: string;
  private readonly consumers = new LiveController<ConsumerList>(this, {
    topic: "consumers",
    ctx: () => this.ctx,
  });

  constructor() {
    super();
    this.period = "day";
    this.date = null;
    this.report = null;
    this.error = "";
  }

  override connectedCallback(): void {
    super.connectedCallback();
    void this.load();
  }

  override render() {
    return html`<div class="stack">
      ${this.renderToolbar()}
      ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}
      ${this.report ? this.renderContent(this.report) : nothing}
    </div>`;
  }

  private renderContent(report: EnergyReport) {
    const consumers = this.consumers.value?.consumers ?? [];
    const day =
      report.period === "day"
        ? html`<view-history-day
            .ctx=${this.ctx}
            .report=${report}
            .consumers=${consumers}
          ></view-history-day>`
        : nothing;
    return html`${day}
      <view-history-energy .ctx=${this.ctx} .report=${report}></view-history-energy>
      <view-history-sessions
        .ctx=${this.ctx}
        .report=${report}
        .consumers=${consumers}
      ></view-history-sessions>`;
  }

  private renderToolbar() {
    const t = this.ctx.t;
    const options = PERIODS.map((value) => ({ value, label: t(`view-history.period.${value}`) }));
    return html`<div class="toolbar">
      <voltgate-mode-switch
        label=${t("view-history.periodLabel")}
        .options=${options}
        .value=${this.period}
        @voltgate-change=${(e: CustomEvent<{ value: string }>) => this.select(e.detail.value as Period)}
      ></voltgate-mode-switch>
      ${this.renderPager()}
    </div>`;
  }

  /** Blättern: vorheriger Zeitraum, Titel, nächster Zeitraum */
  private renderPager() {
    const t = this.ctx.t;
    const title = this.report ? periodTitle(this.report.date, this.period, this.ctx.locale()) : "";
    const button = (n: number, label: string, testid: string, text: string) =>
      html`<voltgate-button
        variant="secondary"
        aria-label=${t(label)}
        data-testid=${testid}
        @click=${() => this.shift(n)}
        >${text}</voltgate-button
      >`;
    return html`${button(-1, "view-history.previous", "previous", "‹")}
      <h2 class="title" data-testid="period-title">${title}</h2>
      ${button(1, "view-history.next", "next", "›")}`;
  }

  private select(period: Period): void {
    this.period = period;
    void this.load();
  }

  private shift(n: number): void {
    if (!this.report) return;
    this.date = shiftDate(this.report.date, this.period, n);
    void this.load();
  }

  /** Fehlergrenze: Energie des Zeitraums laden; Datum und Zeitzone kommen vom Core */
  private async load(): Promise<void> {
    try {
      this.error = "";
      const date = this.date ? `&date=${this.date}` : "";
      this.report = await this.ctx.api<EnergyReport>(
        `/api/v1/history/energy?period=${this.period}${date}`,
      );
    } catch (err) {
      this.error = apiErrorText(this.ctx.t, err);
    }
  }
}

customElements.define("view-history-page", HistoryPage);
