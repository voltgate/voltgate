// Seite „Verlauf“: links der Zeitraum (Tag, Woche, Monat, Jahr), in der Mitte Blättern (nicht über
// den laufenden Zeitraum hinaus), rechts die Ansicht Haus oder Geräte; darunter das Tagesdiagramm
// und der CSV-Export des Tages (nur beim Tag), die Energie und nebeneinander der Verbrauch nach Raum
// bzw. Gerät und die Sitzungen
import type { ConsumerList, ConsumerStatus, EnergyReport, Period } from "@voltgate/sdk/schema";
import { apiErrorText, LiveController, type ViewContext } from "@voltgate/sdk/view";
import { html, LitElement, nothing } from "lit";
import "../breakdown.js";
import "../day.js";
import "../energy.js";
import {
  canGoForward,
  csvKeys,
  dayCsvUrl,
  PERIODS,
  periodTitle,
  SCOPES,
  shiftDate,
  type Scope,
} from "../model.js";
import "../sessions.js";
import { historyStyles } from "../styles.js";

export class HistoryPage extends LitElement {
  static override properties = {
    ctx: { attribute: false },
    period: { state: true },
    scope: { state: true },
    date: { state: true },
    today: { state: true },
    report: { state: true },
    error: { state: true },
  };
  static override styles = historyStyles;
  declare ctx: ViewContext;
  declare period: Period;
  declare scope: Scope;
  /** `null`: heute (laut Core) */
  declare date: string | null;
  /** Heute laut Core, aus dem letzten Bericht ohne Datum */
  declare today: string | null;
  declare report: EnergyReport | null;
  declare error: string;
  private readonly consumers = new LiveController<ConsumerList>(this, {
    topic: "consumers",
    ctx: () => this.ctx,
  });

  constructor() {
    super();
    this.period = "day";
    this.scope = "house";
    this.date = null;
    this.today = null;
    this.report = null;
    this.error = "";
  }

  private offEnv: (() => void) | undefined;

  override connectedCallback(): void {
    super.connectedCallback();
    this.offEnv = this.ctx.onEnvChange(() => this.requestUpdate());
    void this.load();
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.offEnv?.();
  }

  override render() {
    return html`<voltgate-page-header
        heading=${this.ctx.t("view-history.title")}
        subtitle=${this.ctx.t("view-history.subtitle")}
        theme=${this.ctx.theme()}
        >${this.renderDayCsv()}</voltgate-page-header
      >
      <div class="stack">
        ${this.renderToolbar()}
        ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}
        ${this.report ? this.renderContent(this.report) : nothing}
      </div>`;
  }

  /** „Ganzen Tag als CSV“: alle Reihen des Tages im Minutentakt (nur beim Tag) */
  private renderDayCsv() {
    const report = this.report;
    if (!report || report.period !== "day") return nothing;
    const consumers = this.consumers.value?.consumers ?? [];
    return html`<voltgate-button
      slot="actions"
      icon="download"
      data-testid="day-csv"
      href=${dayCsvUrl(report, csvKeys(consumers))}
      >${this.ctx.t("view-history.dayCsv")}</voltgate-button
    >`;
  }

  private renderContent(report: EnergyReport) {
    const consumers = this.consumers.value?.consumers ?? [];
    const day =
      report.period === "day"
        ? html`<view-history-day
            .ctx=${this.ctx}
            .report=${report}
            .consumers=${consumers}
            .scope=${this.scope}
          ></view-history-day>`
        : nothing;
    return html`${day}
      <view-history-energy
        .ctx=${this.ctx}
        .report=${report}
        .today=${this.today}
      ></view-history-energy>
      ${this.renderPair(report, consumers)}`;
  }

  /** Verbrauch nach Raum bzw. Gerät und die Sitzungen nebeneinander */
  private renderPair(report: EnergyReport, consumers: ConsumerStatus[]) {
    return html`<div class="pair">
      <view-history-breakdown
        .ctx=${this.ctx}
        .report=${report}
        .scope=${this.scope}
      ></view-history-breakdown>
      <view-history-sessions
        .ctx=${this.ctx}
        .report=${report}
        .consumers=${consumers}
      ></view-history-sessions>
    </div>`;
  }

  private renderToolbar() {
    const t = this.ctx.t;
    const options = PERIODS.map((value) => ({ value, label: t(`view-history.period.${value}`) }));
    return html`<div class="toolbar">
      <voltgate-mode-switch
        class="periods"
        label=${t("view-history.periodLabel")}
        .options=${options}
        .value=${this.period}
        @voltgate-change=${(e: CustomEvent<{ value: string }>) => this.select(e.detail.value as Period)}
      ></voltgate-mode-switch>
      ${this.renderPager()} ${this.renderScope()}
    </div>`;
  }

  /** Umschalter Haus / Geräte ganz rechts */
  private renderScope() {
    const t = this.ctx.t;
    const options = SCOPES.map((value) => ({ value, label: t(`view-history.scope.${value}`) }));
    return html`<voltgate-mode-switch
      class="scope"
      data-testid="scope"
      label=${t("view-history.scope.label")}
      .options=${options}
      .value=${this.scope}
      @voltgate-change=${(e: CustomEvent<{ value: string }>) => (this.scope = e.detail.value as Scope)}
    ></voltgate-mode-switch>`;
  }

  /** Blättern: vorheriger Zeitraum, Titel, nächster Zeitraum */
  private renderPager() {
    const title = this.report ? periodTitle(this.report.date, this.period, this.ctx.locale()) : "";
    return html`<div class="pager">
      ${this.pageButton(-1, "previous", "chev-l")}
      <h2 class="title" data-testid="period-title">${title}</h2>
      ${this.pageButton(1, "next", "chev-r")}
    </div>`;
  }

  /** Weiter nur, solange der nächste Zeitraum nicht in der Zukunft liegt */
  private canShift(n: number): boolean {
    if (!this.report) return false;
    return n < 0 || canGoForward(this.report.date, this.period, this.today);
  }

  private pageButton(n: number, key: "previous" | "next", icon: string) {
    return html`<button
      class="page"
      aria-label=${this.ctx.t(`view-history.${key}`)}
      data-testid=${key}
      ?disabled=${!this.canShift(n)}
      @click=${() => this.shift(n)}
    >
      <voltgate-icon name=${icon} size="18"></voltgate-icon>
    </button>`;
  }

  private select(period: Period): void {
    this.period = period;
    void this.load();
  }

  private shift(n: number): void {
    if (!this.report || !this.canShift(n)) return;
    this.date = shiftDate(this.report.date, this.period, n);
    void this.load();
  }

  /** Fehlergrenze: Energie des Zeitraums laden; Datum und Zeitzone kommen vom Core */
  private async load(): Promise<void> {
    try {
      this.error = "";
      const date = this.date ? `&date=${this.date}` : "";
      const report = await this.ctx.api<EnergyReport>(
        `/api/v1/history/energy?period=${this.period}${date}`,
      );
      if (!date) this.today = report.date;
      this.report = report;
    } catch (err) {
      this.error = apiErrorText(this.ctx.t, err);
    }
  }
}

customElements.define("view-history-page", HistoryPage);
