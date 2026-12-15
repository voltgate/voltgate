// Stile von voltgate-form; nur Theme-Tokens, Touch-Ziele mindestens 40 px
import { css } from "lit";

export const formStyles = css`
  :host {
    display: grid;
    gap: var(--voltgate-space-3);
    color: var(--voltgate-color-text);
  }
  fieldset {
    display: grid;
    gap: var(--voltgate-space-3);
    margin: 0;
    padding: var(--voltgate-space-3);
    border: 1px solid var(--voltgate-color-border);
    border-radius: var(--voltgate-radius-md);
  }
  legend {
    padding: 0 var(--voltgate-space-1);
    font-weight: var(--voltgate-font-weight-bold);
  }
  details {
    display: grid;
    gap: var(--voltgate-space-3);
  }
  summary {
    cursor: pointer;
    min-height: 40px;
    display: flex;
    align-items: center;
    color: var(--voltgate-color-primary);
  }
  details[open] > summary {
    margin-bottom: var(--voltgate-space-3);
  }
  .field {
    display: grid;
    gap: var(--voltgate-space-1);
    min-width: 0;
  }
  label {
    font-size: var(--voltgate-font-size-sm);
    color: var(--voltgate-color-muted);
  }
  input,
  select,
  textarea {
    font: inherit;
    box-sizing: border-box;
    width: 100%;
    min-height: 40px;
    padding: 0 var(--voltgate-space-3);
    border-radius: var(--voltgate-radius-md);
    border: 1px solid var(--voltgate-color-border);
    background: var(--voltgate-color-bg);
    color: var(--voltgate-color-text);
  }
  textarea {
    padding: var(--voltgate-space-2) var(--voltgate-space-3);
    resize: vertical;
  }
  input:focus-visible,
  select:focus-visible,
  textarea:focus-visible,
  button:focus-visible,
  summary:focus-visible {
    outline: 2px solid var(--voltgate-color-primary);
    outline-offset: 1px;
  }
  [aria-invalid="true"] {
    border-color: var(--voltgate-color-danger);
  }
  label.check {
    display: flex;
    align-items: center;
    gap: var(--voltgate-space-2);
    min-height: 40px;
    color: var(--voltgate-color-text);
    font-size: var(--voltgate-font-size-md);
  }
  label.check input {
    width: 20px;
    height: 20px;
    min-height: auto;
    margin: 0;
  }
  .checks {
    display: grid;
    gap: var(--voltgate-space-1);
  }
  .with-unit,
  .secret {
    display: flex;
    align-items: center;
    gap: var(--voltgate-space-2);
  }
  .unit {
    color: var(--voltgate-color-muted);
  }
  button.link {
    font: inherit;
    min-height: 40px;
    padding: 0 var(--voltgate-space-2);
    border: none;
    background: none;
    color: var(--voltgate-color-danger);
    cursor: pointer;
    white-space: nowrap;
  }
  .hint {
    color: var(--voltgate-color-muted);
  }
  .error {
    color: var(--voltgate-color-danger);
  }
`;
