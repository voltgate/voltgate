// Tagesdiagramm „Leistung“: Minutenwerte, Reihen über Chips ein- und ausschalten. Beim Haus PV als
// Fläche und Ladestand gestrichelt auf der Prozent-Achse rechts, bei den Geräten eine Reihe je
// Verbraucher. Geladen wird nur, wenn sich Zeitraum oder Schlüssel ändern (nicht bei jedem Live-Wert).
import type { ConsumerStatus, EnergyReport, HistorySeries } from "@voltgate/sdk/schema";
import { apiErrorText, type ViewContext } from "@voltgate/sdk/view";
import { html, LitElement, nothing, type PropertyValues } from "lit";
import {
  chartData,
  defaultVisible,
  keysOf,
  seriesDefs,
  toggleSeries,
  type ChartData,
  type Scope,
  type SeriesDef,
} from "./model.js";
import { historyStyles } from "./styles.js";

export class HistoryDay extends LitElement {
  static override properties = {
    ctx: { attribute: false },
    report: { attribute: false },
    consumers: { attribute: false },
    scope: { attribute: false },
    visible: { state: true },
    data: { state: true },
    error: { state: true },
  };
  static override styles = historyStyles;
  declare ctx: ViewContext;
  declare report: EnergyReport;
  declare consumers: ConsumerStatus[];
  declare scope: Scope;
  /** Ids der sichtbaren Reihen; `null` = Standard der Ansicht */
  declare visible: string[] | null;
  declare data: ChartData | null;
  declare error: string;
  /** Abfrage und Reihen (Id und Name) der zuletzt geladenen Werte */
  private loaded = "";

  constructor() {
    super();
    this.consumers = [];
    this.scope = "house";
    this.visible = null;
    this.data = null;
    this.error = "";
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has("scope") && changed.get("scope") !== undefined) this.visible = null;
    const shown = this.shown();
    const query = this.query(shown);
    const key = `${query}#${shown.map((def) => `${def.id}=${def.label}`).join(",")}`;
    if (key === this.loaded) return;
    this.loaded = key;
    void this.load(shown, query, key);
  }

  override render() {
    return html`<voltgate-card heading=${this.ctx.t("view-history.day.title")}>
      ${this.renderChips()}
      ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}
      ${this.renderChart()}
    </voltgate-card>`;
  }

  private defs(): SeriesDef[] {
    return seriesDefs(this.ctx.t, this.consumers, this.scope);
  }

  private visibleIds(): string[] {
    return this.visible ?? defaultVisible(this.scope, this.defs());
  }

  /** Sichtbare Reihen */
  private shown(): SeriesDef[] {
    const visible = this.visibleIds();
    return this.defs().filter((def) => visible.includes(def.id));
  }

  /** Abfrage der Minutenwerte; leer, wenn keine Reihe sichtbar ist */
  private query(shown: readonly SeriesDef[]): string {
    if (shown.length === 0) return "";
    const { from, to } = this.report;
    const keys = encodeURIComponent(keysOf(shown, this.visibleIds()).join(","));
    return `/api/v1/history/series?key=${keys}&from=${from}&to=${to}&resolution=1m`;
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
            ?selected=${this.visibleIds().includes(def.id)}
            @click=${() => (this.visible = toggleSeries(this.visibleIds(), def.id))}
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

  /** Fehlergrenze: Minutenwerte der sichtbaren Reihen laden; eine überholte Antwort verfällt */
  private async load(shown: readonly SeriesDef[], query: string, key: string): Promise<void> {
    if (!query) {
      Object.assign(this, { data: null, error: "" });
      return;
    }
    try {
      const result = await this.ctx.api<HistorySeries>(query);
      if (key === this.loaded) Object.assign(this, { data: chartData(result, shown), error: "" });
    } catch (err) {
      if (key === this.loaded) this.error = apiErrorText(this.ctx.t, err);
    }
  }
}

customElements.define("view-history-day", HistoryDay);
