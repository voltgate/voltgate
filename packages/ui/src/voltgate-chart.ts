// Zeitreihen mit uPlot: Farben aus den Theme-Tokens, Zeitachse und Werte in der Sprache der Seite. Mit
// `describe` lassen sich die Werte per Zeiger und Tastatur ablesen und Zeiträume aufziehen
// (`voltgate-readout`).
import { css, html, LitElement, nothing, type PropertyValues } from "lit";
import { styleMap } from "lit/directives/style-map.js";
import uPlot from "uplot";
import {
  overlayStyles,
  plotArea,
  pointMarks,
  positionOf,
  rangeBand,
  valueNow,
  type PlotArea,
} from "./chart-overlay.js";
import { defineElement } from "./define.js";
import { formatValue } from "./format.js";
import {
  RangePointerController,
  sameRange,
  selectionOf,
  type ChartSelection,
  type PointerState,
} from "./range-pointer.js";
import { ThemeChangeController } from "./theme-change.js";
import { readoutText, type Readout } from "./voltgate-readout.js";

export interface ChartSeries {
  label: string;
  values: (number | null)[];
  /** Token-Name ohne Präfix, z. B. `pv`, `grid`, `battery` (Standard `primary`) */
  color?: string;
  /** Achse: `value` (links, Einheit des Diagramms) oder `percent` (rechts, 0–100 %, Nulllinie wie links) */
  axis?: "value" | "percent";
  /** Strichelung in Pixeln, z. B. `[5, 4]` */
  dash?: number[];
  /** Fläche unter der Linie mit 22 % Deckkraft */
  fill?: boolean;
}

/** Deckkraft der Fläche unter einer Linie */
const FILL_ALPHA = 0.22;

/** Mit Prozentachse: Platz über der Nulllinie mindestens dieser Anteil des Platzes darunter */
const MIN_ABOVE_ZERO = 0.5;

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
  /** IANA-Zeitzone der Zeitachse; ohne Angabe die des Browsers */
  timezone?: string;
  /** Eigene Bedienfläche statt des Zeigers von uPlot */
  interactive?: boolean;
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
    cursor: input.interactive ? { show: false } : { drag: { x: false, y: false } },
    series: [{}, ...input.series.map((s) => seriesOf(s, input))],
    axes: axesOf(input),
    ...(input.timezone ? { tzDate: zoneDate(input.timezone) } : {}),
  };
  if (hasPercent(input.series)) options.scales = alignedScales(input.series);
  const data: uPlot.AlignedData = [
    input.timestamps.map((ms) => ms / 1000),
    ...input.series.map((s) => s.values),
  ];
  return { options, data };
}

/** Lage der Striche auf vollen Stunden der Zeitzone statt der des Browsers */
function zoneDate(timezone: string): (seconds: number) => Date {
  return (seconds) => uPlot.tzDate(new Date(seconds * 1000), timezone);
}

/** Bereiche beider Achsen mit gemeinsamer Nulllinie: Prozent reicht so weit unter 0 wie die Werte */
function alignedScales(series: readonly ChartSeries[]): uPlot.Scales {
  const values = series
    .filter((s) => s.axis !== "percent")
    .flatMap((s) => s.values.filter((v) => v !== null));
  if (values.length === 0) return { pct: { auto: false, range: [0, 100] } };
  const low = values.reduce((a, b) => Math.min(a, b), 0);
  const high = values.reduce((a, b) => Math.max(a, b), -low * MIN_ABOVE_ZERO);
  const [min, max] = uPlot.rangeNum(low, high, 0.1, true) as [number, number];
  return {
    y: { auto: false, range: [min, max] },
    pct: { auto: false, range: [(min / max) * 100, 100] },
  };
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
  const time = new Intl.DateTimeFormat(input.locale, {
    ...{ hour: "2-digit", minute: "2-digit" },
    timeZone: input.timezone,
  });
  const value = (v: number) => {
    const formatted = formatValue(v, input.unit, input.locale);
    return `${formatted.number} ${formatted.unit}`.trim();
  };
  const common = {
    stroke: input.colorOf("muted"),
    grid: { stroke: input.colorOf("divider"), width: 1 },
    ticks: { show: false },
  };
  const axes: uPlot.Axis[] = [
    { ...common, values: (_u, splits) => splits.map((s) => time.format(new Date(s * 1000))) },
    { ...common, size: 70, values: (_u, splits) => splits.map(value) },
  ];
  return hasPercent(input.series) ? [...axes, percentAxis(common, input.locale)] : axes;
}

/** Prozentachse rechts; unter 0 % ohne Beschriftung (Platz für negative Werte der linken Achse) */
function percentAxis(common: uPlot.Axis, locale: string): uPlot.Axis {
  const percent = new Intl.NumberFormat(locale, { maximumFractionDigits: 0 });
  const label = (v: number) => (v < 0 ? "" : `${percent.format(v)} %`);
  return {
    ...common,
    ...{ scale: "pct", side: 1, size: 50, grid: { show: false } },
    values: (_u, splits) => splits.map(label),
  };
}

/** Eigenschaften, bei deren Änderung uPlot neu zeichnet */
const PLOT_PROPERTIES = ["timestamps", "series", "unit", "height", "timezone"] as const;

/** Lage, bis uPlot sie berechnet hat */
const NO_AREA: PlotArea = { left: 0, top: 0, width: 0, height: 0 };

/** Zeitraum in Millisekunden */
export interface ChartRange {
  from: number;
  to: number;
}

/** Ereignis `voltgate-range`: Der Nutzer hat einen Zeitraum gewählt oder aufgehoben (`null`) */
export interface ChartRangeDetail {
  range: ChartRange | null;
}

export class VoltgateChart extends LitElement {
  static override properties = {
    timestamps: { attribute: false },
    series: { attribute: false },
    unit: { type: String },
    height: { type: Number },
    describe: { attribute: false },
    timezone: { type: String },
    label: { type: String },
    step: { type: Number },
    range: { attribute: false },
    hint: { type: String },
    reserve: { type: Number },
    area: { state: true },
  };
  declare timestamps: number[];
  declare series: ChartSeries[];
  declare unit: string;
  declare height: number;
  /** Inhalt der Karte zu einer Auswahl; erst damit lassen sich Werte ablesen */
  declare describe: ((selection: ChartSelection) => Readout | null) | undefined;
  /** IANA-Zeitzone der Zeitachse; ohne Angabe die des Browsers */
  declare timezone: string | undefined;
  /** Name des Diagramms für Screenreader (mit `describe`) */
  declare label: string;
  /** Werte je Pfeiltaste (mit `describe`) */
  declare step: number;
  /** Gewählter Zeitraum (mit `describe`); außerhalb der Zeitachse ist nur der Teil darauf zu sehen */
  declare range: ChartRange | null;
  /** Unter 760 px stehen die Werte fest über der Kurve: Text ohne Auswahl (mit `describe`) */
  declare hint: string;
  /** Höchste Zahl an Zeilen, die `describe` liefert: hält die Höhe unter 760 px fest */
  declare reserve: number;
  /** Lage der Zeichenfläche; `null`, bis uPlot sie berechnet hat */
  declare area: PlotArea | null;
  private plot: uPlot | undefined;
  private readonly resize = new ResizeObserver(() => this.fit());
  private readonly pointer = new RangePointerController(this, {
    target: () => this.surface(),
    count: () => this.timestamps.length,
    indexAt: (clientX) => this.indexAt(clientX),
    step: () => this.step,
    onChange: (state, previous) => this.onSelect(state, previous),
  });

  static override styles = [
    overlayStyles,
    css`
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
    `,
  ];

  constructor() {
    super();
    this.timestamps = [];
    this.series = [];
    this.unit = "";
    this.height = 200;
    this.describe = undefined;
    this.timezone = undefined;
    this.label = "";
    this.step = 1;
    this.range = null;
    this.hint = "";
    this.reserve = 0;
    this.area = null;
    // Das Canvas behält seine Farben: bei Hell/Dunkel neu zeichnen, Auswahl und Zeitraum bleiben
    new ThemeChangeController(this, () => {
      if (this.plot) this.draw();
    });
  }

  override render() {
    const selection = this.describe ? selectionOf(this.pointer.state) : null;
    const readout = selection ? (this.describe?.(selection) ?? null) : null;
    return html`<div class="plot">
      ${this.renderReadout(selection, readout)}
      <div class="canvas">
        <div class="chart"></div>
        ${this.renderSurface(selection, readout)}
      </div>
    </div>`;
  }

  private renderReadout(selection: ChartSelection | null, readout: Readout | null) {
    if (!this.describe) return nothing;
    // Schon vor uPlot rendern: Die feste Zeile auf schmalen Fenstern darf nicht nachrücken
    const { left, top, width } = this.area ?? NO_AREA;
    const xOf = (index: number) => (this.plot ? positionOf(this.plot, this.timestamps, index) : 0);
    return html`<voltgate-readout
      style=${styleMap({ left: `${left}px`, top: `${top}px` })}
      .readout=${readout}
      .x=${xOf(valueNow(selection))}
      .start=${selection?.kind === "range" ? xOf(selection.from) : undefined}
      .width=${width}
      .hint=${this.hint}
      .reserve=${this.reserve}
    ></voltgate-readout>`;
  }

  /** Bedienfläche genau über der Zeichenfläche: ein Schieberegler über die Zeitpunkte */
  private renderSurface(selection: ChartSelection | null, readout: Readout | null) {
    if (!this.describe || !this.area) return nothing;
    const { left, top, width, height } = this.area;
    const box = { left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px` };
    return html`<div
      class="surface"
      role="slider"
      tabindex="0"
      aria-label=${this.label}
      aria-valuemin="0"
      aria-valuemax=${Math.max(this.timestamps.length - 1, 0)}
      aria-valuenow=${valueNow(selection)}
      aria-valuetext=${readoutText(readout) || "–"}
      style=${styleMap(box)}
    >
      ${this.renderMarks(selection)}
    </div>`;
  }

  /** Linie und Punkte am Zeitpunkt bzw. das Band des Zeitraums */
  private renderMarks(selection: ChartSelection | null) {
    const plot = this.plot;
    if (!plot || !selection) return nothing;
    if (selection.kind === "point") return pointMarks(plot, this, selection.index);
    const [from, to] = [selection.from, selection.to];
    return rangeBand(
      positionOf(plot, this.timestamps, from),
      positionOf(plot, this.timestamps, to),
    );
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this.resize.observe(this);
    // Beim Aushängen ist das Diagramm entfernt worden: neu zeichnen
    if (this.hasUpdated) this.requestUpdate();
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.resize.disconnect();
    this.plot?.destroy();
    this.plot = undefined;
  }

  /** Punkt und Zeitraum an ihren Zeitpunkten halten, wenn sich die Zeitachse ändert */
  protected override willUpdate(changed: PropertyValues<this>): void {
    const before = changed.get("timestamps");
    if (before) this.pointer.remap((index) => indexNear(this.timestamps, before[index]));
    if (changed.has("timestamps") || changed.has("range"))
      this.pointer.setRange(rangeOn(this.timestamps, this.range));
  }

  /** Neue Auswahl des Nutzers; gemeldet wird nur ein geänderter Zeitraum */
  private onSelect(state: PointerState, previous: PointerState): void {
    if (sameRange(state.range, previous.range)) return;
    const at = (index: number) => this.timestamps[index] ?? 0;
    this.range = state.range && { from: at(state.range.from), to: at(state.range.to) };
    this.dispatchEvent(
      new CustomEvent<ChartRangeDetail>("voltgate-range", {
        detail: { range: this.range },
        ...{ bubbles: true, composed: true },
      }),
    );
  }

  protected override updated(changed: PropertyValues<this>): void {
    if (this.needsPlot(changed)) this.draw();
  }

  /** Neu zeichnen nur bei neuen Daten (und bei Hell/Dunkel), nicht beim Bewegen des Zeigers */
  private needsPlot(changed: PropertyValues<this>): boolean {
    const toggled = changed.has("describe") && !changed.get("describe") !== !this.describe;
    return !this.plot || toggled || PLOT_PROPERTIES.some((name) => changed.has(name));
  }

  private draw(): void {
    const target = this.renderRoot.querySelector<HTMLElement>(".chart");
    if (!target) return;
    this.plot?.destroy();
    const { options, data } = chartConfig(this.input());
    if (this.describe) options.hooks = { ready: [this.measure], setSize: [this.measure] };
    this.plot = new uPlot(options, data, target);
  }

  private input(): ChartInput {
    const style = getComputedStyle(this);
    return {
      timestamps: this.timestamps,
      series: this.series,
      unit: this.unit,
      locale: document.documentElement.lang || "de",
      colorOf: (token) =>
        style.getPropertyValue(`--voltgate-color-${token}`).trim() || "currentColor",
      ...this.size(),
      timezone: this.timezone,
      interactive: this.describe !== undefined,
    };
  }

  /** uPlot rechnet Maße und Skalen in einem Microtask: Lage der Bedienfläche erst danach lesen */
  private readonly measure = (plot: uPlot) => {
    if (plot === this.plot) this.area = plotArea(plot);
  };

  private fit(): void {
    const { width, height } = this.size();
    if (this.plot && (this.plot.width !== width || this.plot.height !== height))
      this.plot.setSize({ width, height });
  }

  private size(): { width: number; height: number } {
    return { width: Math.max(this.clientWidth, 200), height: this.height };
  }

  private surface(): HTMLElement | null {
    return this.renderRoot?.querySelector<HTMLElement>(".surface") ?? null;
  }

  private indexAt(clientX: number): number {
    const rect = this.surface()?.getBoundingClientRect();
    if (!rect || !this.plot) return 0;
    return this.plot.posToIdx(Math.min(Math.max(clientX - rect.left, 0), rect.width));
  }
}

/** Zeitraum als Index auf der Zeitachse, an ihren Rändern begrenzt; `null`, wenn nichts übrig bleibt */
function rangeOn(timestamps: readonly number[], range: ChartRange | null): PointerState["range"] {
  if (!range || timestamps.length === 0) return null;
  const from = nearestIndex(timestamps, range.from);
  const to = nearestIndex(timestamps, range.to);
  return from < to ? { from, to } : null;
}

/** Index des nächsten Zeitpunkts; `null` außerhalb der Zeitachse */
function indexNear(timestamps: readonly number[], ts: number | undefined): number | null {
  const [first, last] = [timestamps[0], timestamps.at(-1)];
  if (ts === undefined || first === undefined || last === undefined) return null;
  return ts < first || ts > last ? null : nearestIndex(timestamps, ts);
}

/** Index des Zeitpunkts mit dem kleinsten Abstand (aufsteigend sortiert, nicht leer) */
function nearestIndex(timestamps: readonly number[], ts: number): number {
  const after = timestamps.findIndex((each) => each >= ts);
  if (after === -1) return timestamps.length - 1;
  const distance = (index: number) => Math.abs((timestamps[index] ?? Infinity) - ts);
  return after > 0 && distance(after - 1) < distance(after) ? after - 1 : after;
}

defineElement("voltgate-chart", VoltgateChart);
