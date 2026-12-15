// Stile des Baum-Editors (nur Theme-Tokens)
import { css } from "lit";

export const siteStyles = css`
  :host {
    display: block;
    color: var(--voltgate-color-text);
  }
  .stack {
    display: grid;
    gap: var(--voltgate-space-4);
  }
  .node {
    display: grid;
    gap: var(--voltgate-space-2);
  }
  .row,
  .actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--voltgate-space-2);
  }
  .spacer {
    flex: 1;
  }
  .children {
    display: grid;
    gap: var(--voltgate-space-2);
    margin-left: var(--voltgate-space-3);
    padding-left: var(--voltgate-space-3);
    border-left: 2px solid var(--voltgate-color-border);
  }
  .editor {
    display: grid;
    gap: var(--voltgate-space-3);
    padding: var(--voltgate-space-3);
    border: 1px solid var(--voltgate-color-border);
    border-radius: var(--voltgate-radius-md);
    background: var(--voltgate-color-bg);
  }
  .hint {
    color: var(--voltgate-color-muted);
    margin: 0;
  }
  .error {
    color: var(--voltgate-color-danger);
    margin: 0;
  }
  .success {
    color: var(--voltgate-color-success);
    margin: 0;
  }
`;
