// Bedienfläche über der Zeichenfläche von uPlot: Linie, Punkte und Attribute für Screenreader.
// Alles ist HTML über dem Canvas, das Bewegen des Zeigers zeichnet das Diagramm nicht neu.
import { css, html } from "lit";
import { styleMap } from "lit/directives/style-map.js";
import uPlot from "uplot";
import type { ChartSelection } from "./range-pointer.js";
import { toneColor } from "./tone.js";
import type { ChartSeries } from "./voltgate-chart.js";

/** Lage der Zeichenfläche (ohne Achsen) im Diagramm in CSS-Pixeln */
export interface PlotArea {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** Erst ab den Hooks `ready` und `setSize` richtig, vorher rechnet uPlot noch */
export function plotArea(plot: uPlot): PlotArea {
  const { left, top, width, height } = plot.bbox;
  const css = (value: number) => value / uPlot.pxRatio;
  return { left: css(left), top: css(top), width: css(width), height: css(height) };
}

/** `aria-valuenow`: Index des Punkts bzw. des Zeitraum-Endes */
export function valueNow(selection: ChartSelection | null): number {
  if (!selection) return 0;
  return selection.kind === "point" ? selection.index : selection.to;
}

/** Senkrechte Linie am Zeitpunkt und je Reihe ein Punkt; ohne Wert (`null`) kein Punkt */
export function pointMarks(
  plot: uPlot,
  data: { timestamps: readonly number[]; series: readonly ChartSeries[] },
  index: number,
) {
  const x = positionOf(plot, data.timestamps, index);
  const dots = data.series.flatMap((series) => {
    const value = series.values[index] ?? null;
    if (value === null) return [];
    const top = plot.valToPos(value, series.axis === "percent" ? "pct" : "y");
    const style = { left: `${x}px`, top: `${top}px`, background: toneColor(series.color ?? "") };
    return [html`<span class="dot" style=${styleMap(style)}></span>`];
  });
  return html`<span class="line" style=${styleMap({ left: `${x}px` })}></span>${dots}`;
}

/** Band eines Zeitraums zwischen zwei Lagen in px */
export function rangeBand(from: number, to: number) {
  const style = { left: `${from}px`, width: `${to - from}px` };
  return html`<span class="band" style=${styleMap(style)}></span>`;
}

/** Lage des Zeitpunkts mit diesem Index in der Zeichenfläche in px */
export function positionOf(plot: uPlot, timestamps: readonly number[], index: number): number {
  return plot.valToPos((timestamps[index] ?? 0) / 1000, "x");
}

export const overlayStyles = css`
  .plot,
  .canvas {
    position: relative;
  }
  .surface {
    position: absolute;
    outline: none;
  }
  .surface:focus-visible {
    outline: 3px solid var(--voltgate-color-focus-ring);
    border-radius: var(--voltgate-radius-xs);
  }
  .line,
  .band,
  .dot {
    position: absolute;
    pointer-events: none;
  }
  .line {
    top: 0;
    bottom: 0;
    border-left: 1px dashed var(--voltgate-color-muted);
  }
  .band {
    top: 0;
    bottom: 0;
    box-sizing: border-box;
    border: solid var(--voltgate-color-primary);
    border-width: 0 1.5px;
    background: color-mix(in srgb, var(--voltgate-color-primary) 14%, transparent);
  }
  .dot {
    box-sizing: border-box;
    width: 9px;
    height: 9px;
    margin: -4.5px 0 0 -4.5px;
    border: 1.5px solid var(--voltgate-color-surface);
    border-radius: 50%;
  }
`;
