// Tagesdiagramm: Leistung im Minutentakt, Reihen ein- und ausschalten, Ausschnitt des Tages
// (ganzer Tag oder sechs Stunden) als Zoom, der auch auf dem Handy bedienbar ist
import type { ConsumerStatus, EnergyReport, HistorySeries } from "@voltgate/sdk/schema";
import { apiErrorText, type ViewContext } from "@voltgate/sdk/view";
import { html, LitElement, nothing, type PropertyValues } from "lit";
import { chartData, DEFAULT_VISIBLE, seriesDefs, type ChartData, type SeriesDef } from "./model.js";
import { historyStyles } from "./styles.js";

const HOUR_MS = 3_600_000;
/** Ausschnitte: ganzer Tag, dann je sechs Stunden ab Beginn des Tages */
const WINDOWS = ["all", "0", "6", "12", "18"] as const;

export class HistoryDay extends LitElement {
  static override properties = {
    ctx: { attribute: false },
    report: { attribute: false },
    consumers: { attribute: false },
    visible: { state: true },
    window: { state: true },
    data: { state: true },
    error: { state: true },
  };
  static override styles = historyStyles;
  declare ctx: ViewContext;
  declare report: EnergyReport;
  declare consumers: ConsumerStatus[];
  declare visible: string[];
  declare window: (typeof WINDOWS)[number];
  declare data: ChartData | null;
  declare error: string;

  constructor() {
    super();
    this.consumers = [];
    this.visible = [...DEFAULT_VISIBLE];
    this.window = "all";
    this.data = null;
    this.error = "";
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has("report") || changed.has("visible")) void this.load();
  }

  override render() {
    const t = this.ctx.t;
    return html`<voltgate-card heading=${t("view-history.day.title")}>
      <div class="stack">
        ${this.renderChips()} ${this.renderWindows()}
        ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}
        ${this.renderChart()}
      </div>
    </voltgate-card>`;
  }

  private defs(): SeriesDef[] {
    return seriesDefs(this.ctx.t, this.consumers);
  }

  private renderChips() {
    return html`<div class="chips" role="group" aria-label=${this.ctx.t("view-history.day.series")}>
      ${this.defs().map(
        (def) =>
          html`<button
            class="chip"
            style="--chip-color: var(--voltgate-color-${def.color})"
            aria-pressed=${this.visible.includes(def.key)}
            @click=${() => this.toggle(def.key)}
          >
            ${def.label}
          </button>`,
      )}
    </div>`;
  }

  private renderWindows() {
    const options = WINDOWS.map((value) => ({
      value,
      label: this.ctx.t(`view-history.day.window.${value === "all" ? "all" : "hours"}`, {
        from: value,
        to: Number(value) + 6,
      }),
    }));
    return html`<voltgate-mode-switch
      label=${this.ctx.t("view-history.day.windowLabel")}
      .options=${options}
      .value=${this.window}
      @voltgate-change=${(e: CustomEvent<{ value: string }>) =>
        (this.window = e.detail.value as HistoryDay["window"])}
    ></voltgate-mode-switch>`;
  }

  private renderChart() {
    const data = this.data && this.cut(this.data);
    if (!data || data.timestamps.length === 0)
      return html`<p class="hint" data-testid="no-data">${this.ctx.t("view-history.noData")}</p>`;
    return html`<voltgate-chart
      data-testid="day-chart"
      unit="W"
      .height=${240}
      .timestamps=${data.timestamps}
      .series=${data.series}
    ></voltgate-chart>`;
  }

  /** Nur der gewählte Ausschnitt des Tages */
  private cut(data: ChartData): ChartData {
    if (this.window === "all") return data;
    const from = this.report.from + Number(this.window) * HOUR_MS;
    const to = from + 6 * HOUR_MS;
    const keep = data.timestamps.map((ts) => ts >= from && ts < to);
    return {
      timestamps: data.timestamps.filter((_, i) => keep[i]),
      series: data.series.map((s) => ({ ...s, values: s.values.filter((_, i) => keep[i]) })),
    };
  }

  private toggle(key: string): void {
    this.visible = this.visible.includes(key)
      ? this.visible.filter((each) => each !== key)
      : [...this.visible, key];
  }

  /** Fehlergrenze: Minutenwerte der sichtbaren Reihen laden */
  private async load(): Promise<void> {
    if (this.visible.length === 0) {
      this.data = null;
      return;
    }
    try {
      this.error = "";
      const { from, to } = this.report;
      const keys = encodeURIComponent(this.visible.join(","));
      const url = `/api/v1/history/series?key=${keys}&from=${from}&to=${to}&resolution=1m`;
      const result = await this.ctx.api<HistorySeries>(url);
      this.data = chartData(result, this.defs());
    } catch (err) {
      this.error = apiErrorText(this.ctx.t, err);
    }
  }
}

customElements.define("view-history-day", HistoryDay);
