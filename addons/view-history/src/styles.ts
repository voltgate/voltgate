// Gemeinsame Stile der Historie (nur Theme-Tokens)
import { css, html } from "lit";
import type { Translate } from "./model.js";

/** Hinweis auf das Ziehen mit der Maus im Kopf einer Karte; schmal verborgen */
export const dragHint = (t: Translate) =>
  html`<span slot="actions" class="hint drag-hint">${t("view-history.readout.dragHint")}</span>`;

export const historyStyles = css`
  :host {
    display: block;
    color: var(--voltgate-color-text);
  }
  .stack {
    display: grid;
    gap: var(--voltgate-space-3);
  }
  :host([hidden]) {
    display: none;
  }
  /* Zeitraum links, Blättern mittig, Haus / Geräte rechts; schmal: Blättern in eigener Zeile */
  .toolbar {
    display: grid;
    grid-template-columns: 1fr auto 1fr;
    grid-template-areas: "periods pager scope";
    align-items: center;
    gap: var(--voltgate-space-2) var(--voltgate-space-3);
  }
  .periods {
    grid-area: periods;
    justify-self: start;
  }
  .scope {
    grid-area: scope;
    justify-self: end;
  }
  .pager {
    grid-area: pager;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: var(--voltgate-space-1-5);
  }
  @media (max-width: 759px) {
    .toolbar {
      grid-template-columns: auto auto;
      grid-template-areas:
        "periods scope"
        "pager pager";
    }
    .pager {
      justify-content: space-between;
    }
  }
  /* Verbrauch nach Raum bzw. Gerät neben den Sitzungen (2 : 3), schmal untereinander */
  .pair {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    gap: var(--voltgate-space-3);
  }
  .pair > view-history-breakdown {
    flex: 2 1 280px;
    min-width: 0;
  }
  .pair > view-history-sessions {
    flex: 3 1 420px;
    min-width: 0;
  }
  .title {
    margin: 0;
    font-size: var(--voltgate-font-size-md);
    font-weight: 600;
  }
  .page {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: var(--voltgate-layout-touch);
    min-height: var(--voltgate-layout-touch);
    padding: 0;
    border: 0;
    border-radius: var(--voltgate-radius-control);
    background: none;
    color: var(--voltgate-color-muted);
    cursor: pointer;
  }
  .page:hover {
    background: var(--voltgate-color-neutral-subtle);
  }
  .page:disabled {
    background: none;
    color: var(--voltgate-color-disabled-text);
    cursor: default;
  }
  .page:focus-visible {
    outline: 3px solid var(--voltgate-color-focus-ring);
    outline-offset: 1px;
  }
  /* Titel und erste Zeile der Pills auf einer Grundlinie, egal wie viele Zeilen es sind */
  .day-head {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: var(--voltgate-space-1-5) var(--voltgate-space-3);
    margin-bottom: var(--voltgate-space-2-5);
  }
  .day-head h2 {
    margin: 0;
    font-size: var(--voltgate-font-size-card-title);
    font-weight: var(--voltgate-font-weight-bold);
  }
  .day-head .chips {
    position: relative;
    flex: 1 1 340px;
    justify-content: flex-end;
  }
  @media (max-width: 759px) {
    .day-head .chips {
      flex-basis: 100%;
      justify-content: flex-start;
    }
  }
  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: var(--voltgate-space-1-5);
  }
  .tiles {
    display: grid;
    grid-template-columns: repeat(6, minmax(0, 1fr));
    gap: var(--voltgate-space-2-5);
    margin: 0;
  }
  .tiles.with-earnings {
    grid-template-columns: repeat(7, minmax(0, 1fr));
  }
  .tiles div {
    display: grid;
  }
  .tiles dt,
  .hint {
    margin: 0;
    color: var(--voltgate-color-muted);
    font-size: var(--voltgate-font-size-hint);
  }
  .drag-hint {
    white-space: nowrap;
  }
  @media (max-width: 759px) {
    .drag-hint {
      display: none;
    }
  }
  .tiles dd {
    margin: 0;
    font-size: var(--voltgate-font-size-stat);
    font-weight: var(--voltgate-font-weight-heavy);
    font-variant-numeric: tabular-nums;
  }
  @media (max-width: 899px) {
    .tiles {
      grid-template-columns: repeat(3, minmax(0, 1fr));
    }
    /* Mit Erlös: PV, Verbrauch und Autarkie, darunter Bezug und Einspeisung, Kosten und Erlös */
    .tiles.with-earnings {
      grid-template-columns: repeat(6, minmax(0, 1fr));
    }
    .with-earnings > div {
      grid-column: span 3;
    }
    .with-earnings > div:is(:nth-child(1), :nth-child(2), :nth-child(5)) {
      grid-column: span 2;
      order: -1;
    }
  }
  .bars-plot,
  .bars {
    position: relative;
  }
  .bars {
    height: 160px;
  }
  .bars > .surface,
  .bar-list {
    position: absolute;
    inset: 0;
  }
  .bars > .surface:focus-visible {
    outline: 3px solid var(--voltgate-color-focus-ring);
  }
  .bar-list {
    display: flex;
    align-items: stretch;
    gap: var(--voltgate-space-0-5);
  }
  /* Hinter den gewählten Balken, mit dem halben Abstand auf beiden Seiten */
  .bar-band {
    --gap: var(--voltgate-space-0-5);
    position: absolute;
    top: 0;
    bottom: 0;
    left: calc((100% + var(--gap)) * var(--from) - var(--gap) / 2);
    box-sizing: border-box;
    width: calc((100% + var(--gap)) * var(--share));
    border-radius: var(--voltgate-radius-xs);
    background: var(--voltgate-color-neutral-strong);
  }
  .bar-band.range {
    border: solid var(--voltgate-color-primary);
    border-width: 0 1.5px;
    border-radius: 0;
    background: var(--voltgate-color-tint-primary);
  }
  .bucket {
    flex: 1 1 0;
    display: grid;
    grid-template-rows: 1fr auto;
    min-width: 0;
  }
  .columns {
    display: flex;
    align-items: flex-end;
    gap: var(--voltgate-space-0-5);
  }
  .column {
    flex: 1;
    display: flex;
    flex-direction: column-reverse;
    min-height: 1px;
  }
  .pv {
    background: var(--voltgate-color-pv);
  }
  .self {
    background: var(--voltgate-color-home);
  }
  .grid {
    background: var(--voltgate-color-grid);
  }
  .bucket-label {
    overflow: hidden;
    font-size: 0.65rem;
    color: var(--voltgate-color-muted);
    text-align: center;
    white-space: nowrap;
  }
  /* Ein Balken des Monats ist schmaler als eine zweistellige Zahl: nur jeder fünfte Tag, mittig */
  @media (max-width: 759px) {
    .bucket-label {
      display: flex;
      justify-content: center;
      overflow: visible;
    }
    .bucket-label.minor {
      visibility: hidden;
    }
  }
  .legend {
    display: flex;
    flex-wrap: wrap;
    gap: var(--voltgate-space-3);
    margin: 0;
    padding: 0;
    list-style: none;
    font-size: var(--voltgate-font-size-sm);
  }
  .legend span {
    display: inline-block;
    width: 0.75rem;
    height: 0.75rem;
    margin-right: var(--voltgate-space-1);
    border-radius: 2px;
    vertical-align: middle;
  }
  .error {
    margin: 0;
    color: var(--voltgate-color-danger);
  }
`;
