// Tabellen im Look „Klar“ für Shadow-Roots von Shell und Views: `<table class="table">`,
// Gruppenzeile `<tr class="grp">`, Zahlen `.num` rechtsbündig mit gleich breiten Ziffern
import { css } from "lit";

export const tableStyles = css`
  .table-wrap {
    width: 100%;
    overflow-x: auto;
  }
  table.table {
    width: 100%;
    border-collapse: collapse;
    font-size: var(--voltgate-font-size-control);
  }
  .table th {
    padding: 6px 10px;
    border-bottom: 1px solid var(--voltgate-color-border);
    color: var(--voltgate-color-muted);
    font-size: var(--voltgate-font-size-badge);
    font-weight: 600;
    text-align: left;
    white-space: nowrap;
  }
  .table td {
    padding: 7px 10px;
    border-bottom: 1px solid var(--voltgate-color-divider);
    vertical-align: middle;
  }
  .table .grp td {
    padding: 5px 10px;
    background: var(--voltgate-color-surface-sunken);
    color: var(--voltgate-color-muted);
    font-size: var(--voltgate-font-size-hint);
    font-weight: 600;
  }
  .table .num {
    text-align: right;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  .table .strong {
    font-weight: 600;
  }
`;
