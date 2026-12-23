// Stile von voltgate-form nach Entwurf A „Klar“ (`.a-in`, `.a-f`, `.a-cb`); Touch-Ziele mindestens 40 px
import { css } from "lit";
import { selectStyles } from "./select-styles.js";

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
    font-size: var(--voltgate-font-size-label);
    font-weight: var(--voltgate-font-weight-bold);
    color: var(--voltgate-color-text);
  }
  input,
  select,
  textarea {
    font: inherit;
    font-size: var(--voltgate-font-size-sm);
    box-sizing: border-box;
    width: 100%;
    min-height: 36px;
    padding: 0 10px;
    border-radius: var(--voltgate-radius-control);
    border: 1px solid var(--voltgate-color-border);
    background: var(--voltgate-color-surface);
    color: var(--voltgate-color-text);
  }
  ::placeholder {
    color: var(--voltgate-color-placeholder);
  }
  textarea {
    padding: 8px 10px;
    resize: vertical;
  }
  input:focus-visible,
  select:focus-visible,
  textarea:focus-visible {
    border-color: var(--voltgate-color-primary);
    outline: 3px solid var(--voltgate-color-focus-ring);
    outline-offset: 0;
  }
  button:focus-visible,
  summary:focus-visible {
    outline: 3px solid var(--voltgate-color-focus-ring);
    outline-offset: 1px;
  }
  @media (pointer: coarse) {
    input,
    select {
      min-height: var(--voltgate-layout-touch);
    }
  }
  [aria-invalid="true"] {
    border-color: var(--voltgate-color-danger);
  }
  label.check,
  .toggle-row {
    display: flex;
    align-items: center;
    gap: 10px;
    min-height: 32px;
    color: var(--voltgate-color-text);
    font-size: var(--voltgate-font-size-sm);
    font-weight: var(--voltgate-font-weight-normal);
  }
  .toggle-text {
    cursor: pointer;
  }
  /* Häkchen nach „.a-cb“: 18×18, an in Primärfarbe mit Haken */
  label.check input {
    appearance: none;
    position: relative;
    flex: none;
    width: 18px;
    height: 18px;
    min-height: auto;
    margin: 0;
    padding: 0;
    border: 1.5px solid var(--voltgate-color-checkbox-border);
    border-radius: var(--voltgate-radius-xs);
    background: var(--voltgate-color-surface);
    cursor: pointer;
  }
  label.check input:checked {
    background: var(--voltgate-color-primary);
    border-color: var(--voltgate-color-primary);
  }
  label.check input:checked::before {
    content: "";
    position: absolute;
    inset: 0;
    background: var(--voltgate-color-on-primary);
    mask: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M5 12.5l4.5 4.5L19 7.5' fill='none' stroke='black' stroke-width='3.4' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E")
      center / 13px no-repeat;
  }
  label.check input:disabled {
    background: var(--voltgate-color-neutral-subtle);
    border-color: var(--voltgate-color-border);
  }
  @media (pointer: coarse) {
    label.check,
    .toggle-row {
      min-height: var(--voltgate-layout-touch);
    }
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
  /* Feld mit „Neu generieren“: Icon-Button rechts im Eingabefeld */
  .generated {
    position: relative;
    display: block;
  }
  .generated input {
    padding-right: 40px;
  }
  button.regenerate {
    position: absolute;
    top: 50%;
    right: 4px;
    transform: translateY(-50%);
    display: grid;
    place-items: center;
    width: 32px;
    height: 32px;
    padding: 0;
    border: none;
    border-radius: var(--voltgate-radius-control);
    background: none;
    color: var(--voltgate-color-muted);
    cursor: pointer;
  }
  button.regenerate:hover {
    color: var(--voltgate-color-primary);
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
    font-size: var(--voltgate-font-size-hint);
    color: var(--voltgate-color-muted);
  }
  .error {
    color: var(--voltgate-color-danger);
  }
  ${selectStyles}
`;
