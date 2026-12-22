// Gemeinsame Stile der Kartenseiten (Addons, Einstellungen, Benutzer, Konto; nur Tokens):
// Icon-Fläche, Name mit Beschreibung, Listenzeilen, Hinweis, Chips, Zeile, Beschreibungsliste
import { css } from "lit";

export const cardStyles = css`
  .di {
    display: flex;
    align-items: center;
    justify-content: center;
    flex: none;
    width: 32px;
    height: 32px;
    border-radius: var(--voltgate-radius-control);
    background: var(--voltgate-color-neutral-subtle);
    color: var(--voltgate-color-text);
  }
  .dn {
    display: flex;
    align-items: center;
    gap: 10px;
  }
  .dn > div,
  .li .t {
    display: flex;
    flex-direction: column;
    min-width: 0;
    line-height: 1.3;
  }
  .dn small,
  .li small,
  .muted {
    color: var(--voltgate-color-muted);
    font-size: var(--voltgate-font-size-hint);
  }
  .name {
    font-weight: 600;
  }
  .list {
    display: flex;
    flex-direction: column;
  }
  .li {
    display: flex;
    align-items: center;
    gap: 11px;
    padding: 8px 0;
    border-top: 1px solid var(--voltgate-color-divider);
  }
  .li:first-child {
    border-top: 0;
  }
  /* Zeile als Link: wie eine normale Zeile, nicht blau und unterstrichen */
  a.li {
    color: inherit;
    text-decoration: none;
    border-radius: var(--voltgate-radius-control);
  }
  a.li:focus-visible {
    outline: 3px solid var(--voltgate-color-focus-ring);
    outline-offset: -3px;
  }
  .li .t {
    flex: 1;
  }
  .note {
    display: flex;
    align-items: flex-start;
    gap: 10px;
    padding: 10px 12px;
    border-radius: var(--voltgate-radius-control);
    background: var(--voltgate-color-note-bg);
    color: var(--voltgate-color-muted);
    font-size: var(--voltgate-font-size-label);
    line-height: 1.45;
  }
  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  .row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px 8px;
  }
  dl.dl {
    display: grid;
    grid-template-columns: auto 1fr;
    gap: 7px 16px;
    margin: 0;
    font-size: var(--voltgate-font-size-control);
  }
  dl.dl dt {
    color: var(--voltgate-color-muted);
  }
  dl.dl dd {
    margin: 0;
  }
`;
