// Tagesdiagramm „Leistung“: Minutenwerte, Reihen über Chips ein- und ausschalten; PV als Fläche,
// Ladestand gestrichelt auf der Prozent-Achse rechts
import type { ConsumerStatus, EnergyReport, HistorySeries } from "@voltgate/sdk/schema";
import { apiErrorText, type ViewContext } from "@voltgate/sdk/view";
import { html, LitElement, nothing, type PropertyValues } from "lit";
import {
  chartData,
  DEFAULT_VISIBLE,
  keysOf,
  seriesDefs,
  toggleSeries,
  type ChartData,
  type SeriesDef,
} from "./model.js";
import { historyStyles } from "./styles.js";

export class HistoryDay extends LitElement {
  static override properties = {
    ctx: { attribute: false },
    report: { attribute: false },
    consumers: { attribute: false },
    visible: { state: true },
    data: { state: true },
    error: { state: true },
  };
  static override styles = historyStyles;
  declare ctx: ViewContext;
  declare report: EnergyReport;
  declare consumers: ConsumerStatus[];
  /** Ids der sichtbaren Reihen */
  declare visible: string[];
  declare data: ChartData | null;
  declare error: string;

  constructor() {
    super();
    this.consumers = [];
    this.visible = [...DEFAULT_VISIBLE];
    this.data = null;
    this.error = "";
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has("report") || changed.has("visible")) void this.load();
  }

  override render() {
    return html`<voltgate-card heading=${this.ctx.t("view-history.day.title")}>
      ${this.renderChips()}
      ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}
      ${this.renderChart()}
    </voltgate-card>`;
  }

  private defs(): SeriesDef[] {
    return seriesDefs(this.ctx.t, this.consumers);
  }

  private renderChips() {
    return html`<div
      slot="actions"
      class="chips"
      role="group"
      aria-label=${this.ctx.t("view-history.day.series")}
    >
      ${this.defs().map(
        (def) =>
          html`<voltgate-chip
            data-series=${def.id}
            color=${def.color}
            ?selected=${this.visible.includes(def.id)}
            @click=${() => (this.visible = toggleSeries(this.visible, def.id))}
            >${def.label}</voltgate-chip
          >`,
      )}
    </div>`;
  }

  private renderChart() {
    const data = this.data;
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

  /** Fehlergrenze: Minutenwerte der sichtbaren Reihen laden */
  private async load(): Promise<void> {
    const defs = this.defs().filter((def) => this.visible.includes(def.id));
    if (defs.length === 0) {
      this.data = null;
      return;
    }
    try {
      this.error = "";
      const { from, to } = this.report;
      const keys = encodeURIComponent(keysOf(defs, this.visible).join(","));
      const url = `/api/v1/history/series?key=${keys}&from=${from}&to=${to}&resolution=1m`;
      const result = await this.ctx.api<HistorySeries>(url);
      this.data = chartData(result, defs);
    } catch (err) {
      this.error = apiErrorText(this.ctx.t, err);
    }
  }
}

customElements.define("view-history-day", HistoryDay);
