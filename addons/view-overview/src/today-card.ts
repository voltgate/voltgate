// Karte „Heute“ der Übersicht: Verbrauch je Stunde gestapelt nach Quelle (PV, Batterie, Netz) über
// 0–24 Uhr, Ausreißer gekappt mit einem schrägen Bruch (`stackedChart`), darunter die Leiste mit
// Autarkie, PV-Erzeugung, Netzbezug und Einspeisung des Tages aus
// `GET /api/v1/history/energy?period=day`; im Kopf der Verbrauch und der Stand. Gleicher Aufbau wie
// die Tageskarten der Addons (`dayLegend`, `dayCardStyles` aus `@voltgate/ui`). Neu geladen,
// sobald die Zeit der Anlage (`now` aus `site.live`) fünf Minuten weiter ist; „bis“ nennt die
// Anlagenzeit des Ladens.
import type { EnergyReport } from "@voltgate/sdk/schema";
import { apiErrorText, timeOfDay, type ViewContext } from "@voltgate/sdk/view";
import {
  DAY_PLOT_HEIGHT,
  dayAxis,
  dayCardStyles,
  dayLegend,
  statStrip,
  type StatItem,
} from "@voltgate/ui";
import { css, html, LitElement, nothing, svg } from "lit";
import { energyText, percentText } from "./format.js";
import { SOURCES, stackedChart, type Column, type StackedChart } from "./today-model.js";

const RELOAD_MS = 5 * 60_000;
/** Breite des Diagramms in Einheiten der viewBox; gestreckt auf die Breite der Karte */
const UNITS = 1000;
const BAR_GAP = 8;
const HEIGHT = DAY_PLOT_HEIGHT;
const BASE_LINE = svg`<line class="base" x1="0" x2=${UNITS} y1=${HEIGHT - 0.5} y2=${HEIGHT - 0.5}
  vector-effect="non-scaling-stroke"></line>`;
/** Bruch einer gekappten Säule: Höhe der Mitte von oben [px], Anstieg nach rechts und Dicke [px] */
const BREAK_Y = 22;
const BREAK_RISE = 6;
const BREAK_THICKNESS = 3;

export class TodayCard extends LitElement {
  static override properties = {
    ctx: { attribute: false },
    now: { type: Number },
    report: { state: true },
    error: { state: true },
  };
  declare ctx: ViewContext;
  /** Zeit der Anlage in ms (`site.live.ts`), `0` solange unbekannt */
  declare now: number;
  declare report: EnergyReport | null;
  declare error: string;
  private loadedAt = 0;

  static override styles = [
    dayCardStyles,
    css`
      :host {
        display: block;
        height: 100%;
      }
      svg {
        display: block;
      }
      .pv {
        fill: var(--voltgate-color-pv);
      }
      .battery {
        fill: var(--voltgate-color-battery);
      }
      .grid {
        fill: var(--voltgate-color-grid);
      }
      .break {
        fill: var(--voltgate-color-surface);
      }
      .now {
        stroke: var(--voltgate-color-muted);
        stroke-dasharray: 2 2;
      }
      .base {
        stroke: var(--voltgate-color-border);
      }
      .sq {
        width: 8px;
        height: 8px;
        border-radius: 2px;
      }
      .error {
        margin: 0;
        color: var(--voltgate-color-danger);
      }
    `,
  ];

  constructor() {
    super();
    this.now = 0;
    this.report = null;
    this.error = "";
  }

  override connectedCallback(): void {
    super.connectedCallback();
    void this.load();
  }

  /** Erste bekannte Zeit merken (geladen wurde schon beim Einhängen), danach alle fünf Minuten */
  protected override willUpdate(): void {
    if (this.now === 0) return;
    if (this.loadedAt === 0) this.loadedAt = this.now;
    else if (this.now - this.loadedAt >= RELOAD_MS) void this.load();
  }

  override render() {
    const { t } = this.ctx;
    return html`<voltgate-card fill heading=${t("view-overview.today.title")} data-testid="today">
      ${this.renderMeta()}
      ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}
      ${this.report ? this.renderReport(this.report) : nothing}
    </voltgate-card>`;
  }

  /** „Verbrauch 9,1 kWh · bis 12:40“; ohne Bericht nur der Stand */
  private renderMeta() {
    const { t } = this.ctx;
    const parts: string[] = [];
    if (this.report) {
      const energy = energyText(this.report.totals.consumption, this.ctx.locale());
      parts.push(t("view-overview.today.consumptionShort", { energy }));
    }
    if (this.loadedAt > 0) parts.push(t("view-overview.today.until", { time: this.until() }));
    if (parts.length === 0) return nothing;
    return html`<span slot="actions" data-testid="today-meta">${parts.join(" · ")}</span>`;
  }

  /** Stand des Berichts: Anlagenzeit beim Laden (beim ersten Laden die erste bekannte) */
  private until(): string {
    return timeOfDay(this.loadedAt, this.ctx.timezone());
  }

  private renderReport(report: EnergyReport) {
    return html`${this.renderChart(report)} ${dayAxis(1)} ${statStrip(this.stats(report))}`;
  }

  private stats(report: EnergyReport): StatItem[] {
    const { t } = this.ctx;
    const locale = this.ctx.locale();
    const autarky = report.autarky === null ? "–" : percentText(report.autarky * 100, locale);
    const energy = (key: "pv" | "gridImport" | "gridExport"): StatItem => ({
      label: t(`view-overview.today.${key}`),
      value: energyText(report.totals[key], locale),
      testId: `today-${key}`,
    });
    const lead = { label: t("view-overview.today.autarky"), value: autarky, testId: "autarky" };
    return [
      { ...lead, lead: true, tone: "battery" },
      energy("pv"),
      energy("gridImport"),
      energy("gridExport"),
    ];
  }

  private renderChart(report: EnergyReport) {
    const chart = stackedChart(report.buckets);
    return html`${this.renderLegend()}
      <div class="day-plot">
        <svg
          role="img"
          aria-label=${this.ctx.t("view-overview.today.chart")}
          width="100%"
          height=${HEIGHT}
          viewBox="0 0 ${UNITS} ${HEIGHT}"
          preserveAspectRatio="none"
        >
          ${renderBars(chart)} ${chart.capped.map(renderBreak)} ${this.renderNow(report)}
          ${BASE_LINE}
        </svg>
      </div>`;
  }

  /** Linie „jetzt“ in der Zeit der Anlage, nur innerhalb des Tages */
  private renderNow(report: EnergyReport) {
    if (this.now < report.from || this.now >= report.to) return nothing;
    const x = round(((this.now - report.from) / (report.to - report.from)) * UNITS);
    return svg`<line class="now" data-now x1=${x} x2=${x} y1="0" y2=${HEIGHT}
      vector-effect="non-scaling-stroke"></line>`;
  }

  private renderLegend() {
    const { t } = this.ctx;
    return dayLegend(
      SOURCES.map(
        (source) =>
          html`<span
            ><i class="sq" style="background: var(--voltgate-color-${source})"></i>${t(
              `view-overview.today.source.${source}`,
            )}</span
          >`,
      ),
    );
  }

  /** Fehlergrenze der Karte: Meldung statt Zahlen */
  private async load(): Promise<void> {
    this.loadedAt = this.now;
    try {
      this.report = await this.ctx.api<EnergyReport>("/api/v1/history/energy?period=day");
      this.error = "";
    } catch (err) {
      this.error = apiErrorText(this.ctx.t, err);
    }
  }
}

/** Säulen über die ganze Höhe der Zeichenfläche */
function renderBars(chart: StackedChart) {
  return chart.parts.map(
    (part) =>
      svg`<rect class=${part.source} x=${round(part.x * UNITS + BAR_GAP / 2)}
        y=${round(part.y * HEIGHT)} width=${round(part.width * UNITS - BAR_GAP)}
        height=${round(part.height * HEIGHT)}></rect>`,
  );
}

/** Schräger Bruch in Farbe der Karte quer über eine gekappte Säule, etwas breiter als sie */
function renderBreak(column: Column) {
  const left = round(column.x * UNITS);
  const right = round((column.x + column.width) * UNITS);
  const low = BREAK_Y + BREAK_RISE / 2;
  const high = BREAK_Y - BREAK_RISE / 2;
  const points = [
    `${left},${low}`,
    `${right},${high}`,
    `${right},${high + BREAK_THICKNESS}`,
    `${left},${low + BREAK_THICKNESS}`,
  ];
  return svg`<polygon class="break" data-break points=${points.join(" ")}></polygon>`;
}

function round(value: number): number {
  return Math.round(value * 10) / 10;
}

if (!customElements.get("view-overview-today"))
  customElements.define("view-overview-today", TodayCard);
