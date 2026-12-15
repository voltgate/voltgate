// Gemeinsame Stile der Verbraucher-Elemente (nur Theme-Tokens)
import { css } from "lit";

export const consumerStyles = css`
  :host {
    display: block;
    color: var(--voltgate-color-text);
  }
  .stack {
    display: grid;
    gap: var(--voltgate-space-3);
  }
  .head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--voltgate-space-2) var(--voltgate-space-3);
  }
  .grow {
    flex: 1;
    min-width: 8rem;
  }
  .name {
    font: inherit;
    font-weight: 600;
    padding: 0;
    border: none;
    background: none;
    color: inherit;
    cursor: pointer;
    text-align: left;
  }
  .name:focus-visible {
    outline: 2px solid var(--voltgate-color-primary);
    outline-offset: 2px;
  }
  .values {
    display: flex;
    flex-wrap: wrap;
    gap: var(--voltgate-space-3);
  }
  .hint,
  .reason {
    margin: 0;
    color: var(--voltgate-color-muted);
    font-size: var(--voltgate-font-size-sm);
  }
  .manual {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--voltgate-space-2);
    margin: 0;
    font-size: var(--voltgate-font-size-sm);
  }
  .error {
    margin: 0;
    color: var(--voltgate-color-danger);
  }
  .success {
    margin: 0;
    color: var(--voltgate-color-success);
  }
  dl {
    display: grid;
    grid-template-columns: max-content 1fr;
    gap: var(--voltgate-space-1) var(--voltgate-space-4);
    margin: 0;
  }
  dt {
    color: var(--voltgate-color-muted);
  }
  dd {
    margin: 0;
  }
`;
