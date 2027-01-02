// Balken pro Tag bzw. Monat (Woche, Monat, Jahr): PV und Verbrauch, aufgeteilt in Eigenversorgung und
// Netzbezug, darunter die Legende. Bedienung wie im Tagesdiagramm: Eine Karte zeigt die Werte des
// Balkens am Zeiger, Ziehen summiert mehrere. Abschnitte in der Zukunft sind nicht wählbar.
import type { EnergyReport } from "@voltgate/sdk/schema";
import type { ViewContext } from "@voltgate/sdk/view";
import {
  formatValue,
  RangePointerController,
  readoutText,
  selectionOf,
  type ChartSelection,
  type Readout,
} from "@voltgate/ui";
import { html, LitElement, nothing, type PropertyValues } from "lit";
import { styleMap } from "lit/directives/style-map.js";
import { barsOf, selectableBuckets, type Bar } from "./model.js";
import { bucketReadout, bucketRowCount, type BucketSpan } from "./readout.js";
import { historyStyles } from "./styles.js";

/** Tage, die beim Monat auch auf schmalen Fenstern unter den Balken stehen */
const MAJOR_DAYS = new Set([1, 5, 10, 15, 20, 25, 30]);

const spanOf = (selection: ChartSelection): BucketSpan =>
  selection.kind === "range" ? selection : { from: selection.index, to: selection.index };

export class HistoryBars extends LitElement {
  static override properties = {
    ctx: { attribute: false },
    report: { attribute: false },
    today: { attribute: false },
  };
  static override styles = historyStyles;
  declare ctx: ViewContext;
  declare report: EnergyReport;
  /** Heute laut Core, `null` solange unbekannt */
  declare today: string | null;
  private readonly pointer = new RangePointerController(this, {
    target: () => this.surface(),
    count: () => this.count(),
    indexAt: (clientX) => this.indexAt(clientX),
  });
  /** Die Karte rechnet mit der Breite der Balken */
  private readonly resize = new ResizeObserver(() => this.requestUpdate());

  constructor() {
    super();
    this.today = null;
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this.resize.observe(this);
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.resize.disconnect();
  }

  /** Ein anderer Zeitraum hat andere Balken: Auswahl aufheben */
  protected override willUpdate(changed: PropertyValues<this>): void {
    const before = changed.get("report");
    if (!before) return;
    const { period, from } = this.report;
    if (before.period !== period || before.from !== from) this.pointer.reset();
  }

  override render() {
    const selection = selectionOf(this.pointer.state);
    const span = selection && spanOf(selection);
    const env = { t: this.ctx.t, locale: this.ctx.locale() };
    const readout = span && bucketReadout(span, this.report, env);
    return html`<div class="stack">
      <div class="bars-plot">
        ${this.renderReadout(span, readout)}
        <div class="bars">
          ${this.renderBand(selection, span)} ${this.renderList()}
          ${this.renderSurface(span, readout)}
        </div>
      </div>
      ${this.renderLegend()}
    </div>`;
  }

  private renderReadout(span: BucketSpan | null, readout: Readout | null) {
    const width = this.surface()?.getBoundingClientRect().width ?? 0;
    const edge = (index: number) => (index / this.report.buckets.length) * width;
    return html`<voltgate-readout
      .readout=${readout}
      .start=${edge(span?.from ?? 0)}
      .x=${edge((span?.to ?? 0) + 1)}
      .width=${width}
      .hint=${this.ctx.t("view-history.readout.touchHint")}
      .reserve=${bucketRowCount(this.report)}
    ></voltgate-readout>`;
  }

  /** Hinterlegt den Balken am Zeiger bzw. den Zeitraum */
  private renderBand(selection: ChartSelection | null, span: BucketSpan | null) {
    if (!selection || !span) return nothing;
    const style = {
      "--from": String(span.from / this.report.buckets.length),
      "--share": String((span.to - span.from + 1) / this.report.buckets.length),
    };
    return html`<div class="bar-band ${selection.kind}" style=${styleMap(style)}></div>`;
  }

  private renderList() {
    const { bars, max } = barsOf(this.report, this.ctx.t, this.ctx.locale());
    return html`<div class="bar-list" role="list">
      ${bars.map((bar, index) => this.renderBar(bar, max, index))}
    </div>`;
  }

  /** Schieberegler über alle wählbaren Balken; die Liste darunter bleibt für Screenreader lesbar */
  private renderSurface(span: BucketSpan | null, readout: Readout | null) {
    const name = this.report.period === "year" ? "barsMonth" : "barsDay";
    return html`<div
      class="surface"
      role="slider"
      tabindex="0"
      aria-label=${this.ctx.t(`view-history.readout.${name}`)}
      aria-valuemin="0"
      aria-valuemax=${Math.max(this.count() - 1, 0)}
      aria-valuenow=${span?.to ?? 0}
      aria-valuetext=${readoutText(readout) || "–"}
    ></div>`;
  }

  private energy(wh: number): string {
    const value = formatValue(wh, "Wh", this.ctx.locale());
    return `${value.number} ${value.unit}`;
  }

  private renderBar(bar: Bar, max: number, index: number) {
    const pct = (wh: number) => `${(wh / max) * 100}%`;
    const name = `${bar.label}: ${this.ctx.t("view-history.energy.pv")} ${this.energy(bar.pv)}, ${this.ctx.t("view-history.energy.consumption")} ${this.energy(bar.consumption)}`;
    return html`<div class="bucket" role="listitem" aria-label=${name}>
      <div class="columns">
        <div class="column" style="height: ${pct(bar.pv)}">
          <div class="pv" style="flex: 1"></div>
        </div>
        <div class="column" style="height: ${pct(bar.consumption)}">${this.renderShares(bar)}</div>
      </div>
      <span class="bucket-label ${this.isMinor(index) ? "minor" : ""}">${bar.label}</span>
    </div>`;
  }

  /** Verbrauch: unten Eigenversorgung, darüber Netzbezug */
  private renderShares(bar: Bar) {
    if (bar.consumption <= 0) return nothing;
    return html`<div class="self" style="flex: ${bar.self}"></div>
      <div class="grid" style="flex: ${bar.grid}"></div>`;
  }

  private renderLegend() {
    const t = this.ctx.t;
    const items: [string, string][] = [
      ["pv", t("view-history.energy.pv")],
      ["self", t("view-history.energy.self")],
      ["grid", t("view-history.energy.gridImport")],
    ];
    return html`<ul class="legend">
      ${items.map(([cls, label]) => html`<li><span class=${cls}></span>${label}</li>`)}
    </ul>`;
  }

  /** Beschriftung, die auf schmalen Fenstern keinen Platz hat */
  private isMinor(index: number): boolean {
    return this.report.period === "month" && !MAJOR_DAYS.has(index + 1);
  }

  private count(): number {
    return selectableBuckets(this.report.buckets, this.today);
  }

  private surface(): HTMLElement | null {
    return this.renderRoot?.querySelector<HTMLElement>(".surface") ?? null;
  }

  private indexAt(clientX: number): number {
    const rect = this.surface()?.getBoundingClientRect();
    if (!rect?.width) return 0;
    return Math.floor(((clientX - rect.left) / rect.width) * this.report.buckets.length);
  }
}

customElements.define("view-history-bars", HistoryBars);
