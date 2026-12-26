// Gemeinsame Stile der Shell-Seiten (Formulare, Abschnitte, Meldungen; Auswahlfelder aus @voltgate/ui)
import { selectStyles } from "@voltgate/ui";
import { css } from "lit";

export const pageStyles = css`
  :host {
    display: block;
    color: var(--voltgate-color-text);
  }
  h1 {
    font-size: var(--voltgate-font-size-xl);
    margin: 0 0 var(--voltgate-space-4);
  }
  a {
    color: var(--voltgate-color-primary);
  }
  /* Ausdrückliche Warnung, z. B. Stufe „Lokal“ oder „von Dritten“ */
  p.warning {
    margin: 0;
    padding: var(--voltgate-space-3);
    border-left: 4px solid var(--voltgate-color-warning);
    background: var(--voltgate-color-bg);
  }
  p.hint {
    color: var(--voltgate-color-muted);
    margin: 0 0 var(--voltgate-space-3);
  }
  .stack {
    display: grid;
    gap: var(--voltgate-space-4);
  }
  /* Breite Inhalte (Tabellen) scrollen in ihrer Karte statt die Seite zu verbreitern */
  .stack > * {
    min-width: 0;
  }
  form {
    display: grid;
    gap: var(--voltgate-space-3);
  }
  label {
    display: grid;
    gap: var(--voltgate-space-1);
    font-size: var(--voltgate-font-size-sm);
    color: var(--voltgate-color-muted);
  }
  input,
  select {
    font: inherit;
    min-height: 40px;
    padding: 0 var(--voltgate-space-3);
    border-radius: var(--voltgate-radius-md);
    border: 1px solid var(--voltgate-color-border);
    background: var(--voltgate-color-bg);
    color: var(--voltgate-color-text);
  }
  input:focus-visible,
  select:focus-visible {
    outline: 2px solid var(--voltgate-color-primary);
    outline-offset: 1px;
  }
  label.inline {
    display: flex;
    align-items: center;
    gap: var(--voltgate-space-2);
    color: var(--voltgate-color-text);
    font-size: var(--voltgate-font-size-md);
  }
  label.inline input {
    min-height: auto;
    width: 20px;
    height: 20px;
  }
  .error {
    color: var(--voltgate-color-danger);
    margin: 0;
  }
  .success {
    color: var(--voltgate-color-success);
    margin: 0;
  }
  code,
  pre {
    font-family: var(--voltgate-font-family-mono);
    font-size: var(--voltgate-font-size-sm);
  }
  ${selectStyles}
`;

/** Einzelnes Formular mittig (Anmeldung, Einrichtung, neues Passwort): allein und innerhalb des Rahmens */
export const formPageStyles = [
  pageStyles,
  css`
    :host {
      max-width: 420px;
      margin: 10vh auto 0;
    }
  `,
];
