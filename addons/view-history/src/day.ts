// Tagesdiagramm „Leistung“: Minutenwerte, Reihen über Chips ein- und ausschalten. Beim Haus PV als
// Fläche und Ladestand gestrichelt auf der Prozent-Achse rechts, bei den Geräten eine Reihe je
// Verbraucher; die Auswahl der Chips merkt sich der Browser. Geladen wird nur, wenn sich Zeitraum
// oder Schlüssel ändern (nicht bei jedem Live-Wert). Am Zeiger zeigt eine Karte die Werte,
// Ziehen summiert einen Zeitraum.
import type { ConsumerStatus, EnergyReport, HistorySeries } from "@voltgate/sdk/schema";
import { apiErrorText, type ViewContext } from "@voltgate/sdk/view";
import type { ChartRange, ChartRangeDetail, ChartSelection, Readout } from "@voltgate/ui";
import { html, LitElement, nothing, type PropertyValues } from "lit";
import {
  chartData,
  keysOf,
  READOUT_KEYS,
  seriesDefs,
  visibleSeries,
  type ChartData,
  type Scope,
  type SeriesDef,
} from "./model.js";
import { pointReadout, rangeReadout, readoutRows, type DayInput } from "./readout.js";
import { daySamples } from "./samples.js";
import { loadSeriesChoice, saveSeriesChoice, type SeriesChoice } from "./series-choice.js";
import { dragHint, historyStyles } from "./styles.js";

/** Pfeiltasten springen um so viele Minuten */
const KEY_STEP = 5;

/** Antwort mit der Ansicht und den Reihen der Abfrage: Kurve und Karte passen immer zusammen */
interface DayData extends DayInput {
  chart: ChartData;
}

export class HistoryDay extends LitElement {
  static override properties = {
    ctx: { attribute: false },
    report: { attribute: false },
    consumers: { attribute: false },
    scope: { attribute: false },
    choice: { state: true },
    data: { state: true },
    error: { state: true },
    range: { state: true },
  };
  static override styles = historyStyles;
  declare ctx: ViewContext;
  declare report: EnergyReport;
  declare consumers: ConsumerStatus[];
  declare scope: Scope;
  /** Selbst ein- und ausgeschaltete Reihen beider Ansichten; für die übrigen gilt der Standard */
  declare choice: SeriesChoice;
  declare data: DayData | null;
  declare error: string;
  /**
   * Gewählter Zeitraum als Zeitpunkte: übersteht Chips und den Wechsel Haus/Geräte, auch wenn das
   * Diagramm dabei verschwindet. Erst ein anderer Tag hebt ihn auf.
   */
  declare range: ChartRange | null;
  /** Abfrage und Reihen (Id und Name) der zuletzt geladenen Werte */
  private loaded = "";

  constructor() {
    super();
    this.consumers = [];
    this.scope = "house";
    this.choice = loadSeriesChoice();
    this.data = null;
    this.error = "";
    this.range = null;
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    const before = changed.get("report");
    if (before && before.from !== this.report.from) this.range = null;
    const shown = this.shown();
    const query = this.query(shown);
    const key = `${query}#${shown.map((def) => `${def.id}=${def.label}`).join(",")}`;
    if (key === this.loaded) return;
    this.loaded = key;
    void this.load(shown, query, key);
  }

  override render() {
    return html`<voltgate-card heading=${this.ctx.t("view-history.day.title")}>
      ${this.data?.chart.timestamps.length ? dragHint(this.ctx.t) : nothing} ${this.renderChips()}
      ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}
      ${this.renderChart()}
    </voltgate-card>`;
  }

  private defs(): SeriesDef[] {
    return seriesDefs(this.ctx.t, this.consumers, this.scope);
  }

  private visibleIds(): string[] {
    return visibleSeries(this.scope, this.defs(), this.choice);
  }

  /** Reihe ein- bzw. ausblenden und im Browser merken */
  private toggle(id: string): void {
    this.choice = { ...this.choice, [id]: !this.visibleIds().includes(id) };
    saveSeriesChoice(this.choice);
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
    const extra = this.scope === "house" ? READOUT_KEYS : [];
    const all = new Set([...keysOf(shown, this.visibleIds()), ...extra]);
    const keys = encodeURIComponent([...all].join(","));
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
            @click=${() => this.toggle(def.id)}
            >${def.label}</voltgate-chip
          >`,
      )}
    </div>`;
  }

  /** Karte zur Auswahl; festes Feld, damit das Diagramm nicht bei jedem Rendern neu rechnet */
  private readonly describe = (selection: ChartSelection): Readout | null => {
    if (!this.data) return null;
    const env = {
      ...{ t: this.ctx.t, locale: this.ctx.locale() },
      timezone: this.report.timezone,
    };
    return selection.kind === "point"
      ? pointReadout(selection.index, this.data, env)
      : rangeReadout(selection, this.data, env);
  };

  private readonly onRange = (event: CustomEvent<ChartRangeDetail>) => {
    this.range = event.detail.range;
  };

  private renderChart() {
    const data = this.data;
    if (!data?.chart.timestamps.length)
      return html`<p class="hint" data-testid="no-data">${this.ctx.t("view-history.noData")}</p>`;
    return html`<voltgate-chart
      data-testid="day-chart"
      unit="W"
      .height=${240}
      .timestamps=${data.chart.timestamps}
      .series=${data.chart.series}
      .describe=${this.describe}
      .timezone=${this.report.timezone}
      .label=${this.ctx.t("view-history.readout.chart")}
      .step=${KEY_STEP}
      .range=${this.range}
      .hint=${this.ctx.t("view-history.readout.touchHint")}
      .reserve=${readoutRows(data.scope, data.defs)}
      @voltgate-range=${this.onRange}
    ></voltgate-chart>`;
  }

  /** Fehlergrenze: Minutenwerte der sichtbaren Reihen laden; eine überholte Antwort verfällt */
  private async load(shown: readonly SeriesDef[], query: string, key: string): Promise<void> {
    if (!query) {
      Object.assign(this, { data: null, error: "" });
      return;
    }
    const scope = this.scope;
    try {
      const samples = daySamples(await this.ctx.api<HistorySeries>(query));
      if (key !== this.loaded) return;
      const data: DayData = { samples, scope, defs: shown, chart: chartData(samples, shown) };
      Object.assign(this, { data, error: "" });
    } catch (err) {
      if (key === this.loaded) this.error = apiErrorText(this.ctx.t, err);
    }
  }
}

customElements.define("view-history-day", HistoryDay);
