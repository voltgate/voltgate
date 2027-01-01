// Stile der Kurve im Popup der Hausbatterie (`outlook-plan.ts`)
import { pendingHatch } from "@voltgate/ui";
import { css } from "lit";
import { LABEL_GAP } from "./outlook-plan-labels.js";

/** Aufheben: schräge Streifen in der Farbe der Batterie */
const holdHatch = css`repeating-linear-gradient(
  135deg,
  color-mix(in srgb, var(--voltgate-color-battery) 45%, transparent) 0 2px,
  transparent 2px 6px
)`;

export const planStyles = css`
  :host {
    display: block;
    color: var(--voltgate-color-text);
  }
  h3 {
    margin: 0 0 var(--voltgate-space-1);
    color: var(--voltgate-color-muted);
    font-size: var(--voltgate-font-size-hint);
    font-weight: var(--voltgate-font-weight-normal);
  }
  .chart {
    display: flow-root;
    position: relative;
  }
  .plot {
    position: relative;
    height: 150px;
    /* Platz für Beschriftungen über der 100-%-Linie, HEADROOM in outlook-plan-labels.ts */
    margin-top: var(--voltgate-space-4);
  }
  .plot > *,
  .level span {
    position: absolute;
  }
  svg {
    inset: 0;
    width: 100%;
    height: 100%;
    overflow: visible;
  }
  .area {
    fill: color-mix(in srgb, var(--voltgate-color-battery) 13%, transparent);
  }
  .line,
  .reserve {
    fill: none;
    vector-effect: non-scaling-stroke;
  }
  .line {
    stroke: var(--voltgate-color-battery);
    stroke-width: 2.5;
    stroke-linejoin: round;
  }
  .reserve {
    stroke: var(--voltgate-color-muted);
    stroke-width: 1;
    stroke-dasharray: 4 4;
  }
  .rest {
    display: flex;
    top: 0;
    right: 0;
    bottom: 0;
    align-items: center;
    justify-content: center;
    background: ${pendingHatch};
    color: var(--voltgate-color-muted);
    font-size: var(--voltgate-font-size-hint);
    text-align: center;
  }
  .level {
    right: 0;
    left: 0;
    height: 0;
    border-top: 1px solid var(--voltgate-color-border);
  }
  .level span {
    right: 0;
    line-height: 15px;
  }
  .level span,
  .label.small {
    color: var(--voltgate-color-muted);
    font-size: var(--voltgate-font-size-hint);
  }
  .column {
    top: 0;
    bottom: 0;
    left: min(var(--left), calc(100% - 5px));
    width: max(var(--width), 5px);
  }
  .column.charge {
    background: color-mix(in srgb, var(--voltgate-color-battery) 32%, transparent);
  }
  .column.hold,
  .swatch.hold {
    background: ${holdHatch};
  }
  .point {
    box-sizing: border-box;
    width: 12px;
    height: 12px;
    border: 2px solid var(--voltgate-color-surface);
    border-radius: 50%;
    background: var(--voltgate-color-battery);
    transform: translate(-50%, -50%);
  }
  .label {
    --x: 0px;
    --y: 0px;
    transform: translate(var(--x), var(--y));
  }
  .label,
  .level span {
    font-variant-numeric: tabular-nums;
    text-shadow:
      0 0 2px var(--voltgate-color-surface),
      1px 1px 1px var(--voltgate-color-surface),
      -1px -1px 1px var(--voltgate-color-surface);
    white-space: nowrap;
  }
  .label.value {
    font-size: var(--voltgate-font-size-card-title);
    font-weight: var(--voltgate-font-weight-heavy);
  }
  .label.start {
    --x: ${LABEL_GAP.x}px;
  }
  .label.center {
    --x: -50%;
  }
  .label.end {
    --x: calc(-100% - ${LABEL_GAP.x}px);
  }
  .label.above {
    --y: calc(-100% - ${LABEL_GAP.y}px);
  }
  .label.below {
    --y: ${LABEL_GAP.y}px;
  }
  .band {
    top: 0;
    bottom: 0;
    min-width: 1px;
    background: color-mix(in srgb, var(--voltgate-color-text) 14%, transparent);
  }
  .surface {
    inset: 0;
    cursor: crosshair;
  }
  .surface:focus-visible {
    border-radius: var(--voltgate-radius-control);
    outline: 3px solid var(--voltgate-color-focus-ring);
  }
  .sun-track {
    position: relative;
    height: 4px;
    margin-top: var(--voltgate-space-1);
  }
  .sun-track .sun {
    position: absolute;
    height: 100%;
    border-radius: 2px;
    background: var(--voltgate-color-pv);
  }
  .axis {
    position: relative;
    height: 1.4em;
    margin-top: var(--voltgate-space-0-5);
    color: var(--voltgate-color-muted);
    font-size: var(--voltgate-font-size-hint);
    font-variant-numeric: tabular-nums;
  }
  .axis span {
    position: absolute;
    white-space: nowrap;
  }
  .axis .mark {
    transform: translateX(-50%);
  }
  .legend {
    display: flex;
    flex-wrap: wrap;
    gap: var(--voltgate-space-1) var(--voltgate-space-3);
    margin: var(--voltgate-space-2) 0 0;
    padding: 0;
    color: var(--voltgate-color-muted);
    font-size: var(--voltgate-font-size-hint);
    list-style: none;
  }
  .legend li {
    display: flex;
    align-items: center;
    gap: var(--voltgate-space-1);
  }
  .swatch {
    width: 9px;
    height: 9px;
    border-radius: 2px;
  }
  .swatch.charge {
    background: color-mix(in srgb, var(--voltgate-color-battery) 55%, transparent);
  }
  .swatch.pending {
    background: ${pendingHatch};
  }
  .swatch.sun {
    background: var(--voltgate-color-pv);
  }
  @media (max-width: 759px) {
    .plot {
      height: 170px;
    }
  }
`;
