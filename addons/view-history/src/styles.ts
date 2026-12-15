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
  .toolbar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--voltgate-space-2) var(--voltgate-space-3);
  }
  .title {
    flex: 1;
    min-width: 10rem;
    margin: 0;
    font-size: var(--voltgate-font-size-md, 1rem);
    font-weight: 600;
  }
  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: var(--voltgate-space-2);
  }
  .chip {
    font: inherit;
    font-size: var(--voltgate-font-size-sm);
    min-height: 32px;
    padding: 0 var(--voltgate-space-3);
    border: 1px solid var(--voltgate-color-border);
    border-radius: var(--voltgate-radius-full);
    background: var(--voltgate-color-surface);
    color: var(--voltgate-color-text);
    cursor: pointer;
  }
  .chip[aria-pressed="true"] {
    border-color: var(--chip-color, var(--voltgate-color-primary));
    box-shadow: inset 0 -3px 0 var(--chip-color, var(--voltgate-color-primary));
  }
  .chip:focus-visible,
  select:focus-visible,
  a:focus-visible {
    outline: 2px solid var(--voltgate-color-primary);
    outline-offset: 2px;
  }
  .totals {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(8.5rem, 1fr));
    gap: var(--voltgate-space-2) var(--voltgate-space-3);
    margin: 0;
  }
  .totals div {
    display: grid;
  }
  .totals dt,
  .hint {
    margin: 0;
    color: var(--voltgate-color-muted);
    font-size: var(--voltgate-font-size-sm);
  }
  .totals dd {
    margin: 0;
    font-weight: 600;
  }
  .bars {
    display: flex;
    align-items: stretch;
    gap: 2px;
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
    gap: 1px;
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
  .table {
    width: 100%;
    overflow-x: auto;
  }
  table {
    width: 100%;
    border-collapse: collapse;
    font-size: var(--voltgate-font-size-sm);
  }
  th,
  td {
    padding: var(--voltgate-space-1) var(--voltgate-space-2);
    border-bottom: 1px solid var(--voltgate-color-border);
    text-align: left;
    white-space: nowrap;
  }
  td.number,
  th.number {
    text-align: right;
  }
  select {
    font: inherit;
    min-height: 36px;
    padding: 0 var(--voltgate-space-2);
    border: 1px solid var(--voltgate-color-border);
    border-radius: var(--voltgate-radius-sm);
    background: var(--voltgate-color-surface);
    color: var(--voltgate-color-text);
  }
  a.download {
    color: var(--voltgate-color-primary);
  }
  .error {
    margin: 0;
    color: var(--voltgate-color-danger);
  }
`;
