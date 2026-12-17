// Zeitreihen mit uPlot: Farben aus den Theme-Tokens, Zeitachse und Werte in der Sprache der Seite
import { css, html, LitElement, type PropertyValues } from "lit";
import uPlot from "uplot";
import { defineElement } from "./define.js";
import { formatValue } from "./format.js";

export interface ChartSeries {
  label: string;
  values: (number | null)[];
  /** Token-Name ohne Präfix, z. B. `pv`, `grid`, `battery` (Standard `primary`) */
  color?: string;
  /** Achse: `value` (links, Einheit des Diagramms) oder `percent` (rechts, 0–100 %) */
  axis?: "value" | "percent";
  /** Strichelung in Pixeln, z. B. `[5, 4]` */
  dash?: number[];
  /** Fläche unter der Linie mit 22 % Deckkraft */
  fill?: boolean;
}

/** Deckkraft der Fläche unter einer Linie */
const FILL_ALPHA = 0.22;

export interface ChartInput {
  /** Zeitpunkte in Millisekunden */
  timestamps: number[];
  series: ChartSeries[];
  unit: string;
  locale: string;
  /** Farbe zu einem Token-Namen (aus den CSS-Variablen des Elements) */
  colorOf: (token: string) => string;
  width: number;
  height: number;
}

/** uPlot-Optionen und Daten (ohne DOM; testbar) */
export function chartConfig(input: ChartInput): {
  options: uPlot.Options;
  data: uPlot.AlignedData;
} {
  const options: uPlot.Options = {
    width: input.width,
    height: input.height,
    legend: { show: false },
    cursor: { drag: { x: false, y: false } },
    series: [{}, ...input.series.map((s) => seriesOf(s, input))],
    axes: axesOf(input),
  };
  if (hasPercent(input.series)) options.scales = { pct: { auto: false, range: [0, 100] } };
  const data: uPlot.AlignedData = [
    input.timestamps.map((ms) => ms / 1000),
    ...input.series.map((s) => s.values),
  ];
  return { options, data };
}

function hasPercent(series: readonly ChartSeries[]): boolean {
  return series.some((s) => s.axis === "percent");
}

function seriesOf(series: ChartSeries, input: ChartInput): uPlot.Series {
  const color = input.colorOf(series.color ?? "primary");
  return {
    label: series.label,
    stroke: color,
    width: 2,
    ...(series.axis === "percent" ? { scale: "pct" } : {}),
    ...(series.dash ? { dash: series.dash } : {}),
    ...(series.fill ? { fill: translucent(color, FILL_ALPHA) } : {}),
  };
}

/** Farbe mit Deckkraft: Hex direkt mit Alpha, sonst über `color-mix` */
export function translucent(color: string, alpha: number): string {
  if (/^#[0-9a-f]{6}$/i.test(color)) {
    return `${color}${Math.round(alpha * 255)
      .toString(16)
      .padStart(2, "0")}`;
  }
  return `color-mix(in srgb, ${color} ${Math.round(alpha * 100)}%, transparent)`;
}

/** Zeitachse (Stunde:Minute), Wertachse (Zahl mit Einheit) und bei Bedarf Prozent rechts */
function axesOf(input: ChartInput): uPlot.Axis[] {
  const time = new Intl.DateTimeFormat(input.locale, { hour: "2-digit", minute: "2-digit" });
  const value = (v: number) => {
    const formatted = formatValue(v, input.unit, input.locale);
    return `${formatted.number} ${formatted.unit}`.trim();
  };
  const percent = new Intl.NumberFormat(input.locale, { maximumFractionDigits: 0 });
  const common = {
    stroke: input.colorOf("muted"),
    grid: { stroke: input.colorOf("divider"), width: 1 },
    ticks: { show: false },
  };
  const axes: uPlot.Axis[] = [
    { ...common, values: (_u, splits) => splits.map((s) => time.format(new Date(s * 1000))) },
    { ...common, size: 70, values: (_u, splits) => splits.map(value) },
  ];
  if (!hasPercent(input.series)) return axes;
  const pct: uPlot.Axis = { ...common, scale: "pct", side: 1, size: 50, grid: { show: false } };
  return [...axes, { ...pct, values: (_u, splits) => splits.map((s) => `${percent.format(s)} %`) }];
}

export class VoltgateChart extends LitElement {
  static override properties = {
    timestamps: { attribute: false },
    series: { attribute: false },
    unit: { type: String },
    height: { type: Number },
  };
  declare timestamps: number[];
  declare series: ChartSeries[];
  declare unit: string;
  declare height: number;
  private plot: uPlot | undefined;
  private readonly resize = new ResizeObserver(() => this.plot?.setSize(this.size()));

  static override styles = css`
    :host {
      display: block;
    }
    /* Grundstile aus uPlot.css: ohne sie ist das Canvas bei hoher Pixeldichte zu groß und die
       Achsen liegen unter dem Diagramm (überdecken dann den Rest der Seite) */
    .uplot {
      width: min-content;
      line-height: 1.5;
    }
    .u-wrap {
      position: relative;
      user-select: none;
    }
    .u-over,
    .u-under,
    .u-axis {
      position: absolute;
    }
    canvas {
      display: block;
      position: relative;
      width: 100%;
      height: 100%;
    }
    .u-select,
    .u-cursor-x,
    .u-cursor-y,
    .u-cursor-pt {
      position: absolute;
      top: 0;
      left: 0;
      pointer-events: none;
    }
    .u-cursor-x {
      height: 100%;
      border-right: 1px dashed var(--voltgate-color-muted);
    }
    .u-cursor-y {
      width: 100%;
      border-bottom: 1px dashed var(--voltgate-color-muted);
    }
    .u-cursor-pt {
      border-radius: 50%;
      border: 0 solid;
    }
    .u-off {
      display: none;
    }
  `;

  constructor() {
    super();
    this.timestamps = [];
    this.series = [];
    this.unit = "";
    this.height = 200;
  }

  override render() {
    return html`<div class="chart"></div>`;
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this.resize.observe(this);
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.resize.disconnect();
    this.plot?.destroy();
    this.plot = undefined;
  }

  /** Bei neuen Daten oder Einstellungen neu zeichnen */
  protected override updated(_changed: PropertyValues): void {
    const target = this.renderRoot.querySelector<HTMLElement>(".chart");
    if (!target) return;
    this.plot?.destroy();
    const style = getComputedStyle(this);
    const { options, data } = chartConfig({
      timestamps: this.timestamps,
      series: this.series,
      unit: this.unit,
      locale: document.documentElement.lang || "de",
      colorOf: (token) =>
        style.getPropertyValue(`--voltgate-color-${token}`).trim() || "currentColor",
      ...this.size(),
    });
    this.plot = new uPlot(options, data, target);
  }

  private size(): { width: number; height: number } {
    return { width: Math.max(this.clientWidth, 200), height: this.height };
  }
}

defineElement("voltgate-chart", VoltgateChart);
