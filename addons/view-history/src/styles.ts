// Gemeinsame Stile der Historie (nur Theme-Tokens)
import { css } from "lit";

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
  .tiles div {
    display: grid;
  }
  .tiles dt,
  .hint {
    margin: 0;
    color: var(--voltgate-color-muted);
    font-size: var(--voltgate-font-size-hint);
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
  }
  .bars {
    display: flex;
    align-items: stretch;
    gap: var(--voltgate-space-0-5);
    height: 160px;
    overflow-x: auto;
  }
  .bucket {
    flex: 1 0 10px;
    display: grid;
    grid-template-rows: 1fr auto;
    min-width: 10px;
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
