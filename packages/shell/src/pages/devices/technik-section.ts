// Bereich „Technik“ unter den Spalten des Gerätedetails: Linie, Überschrift und „Einblenden“ bzw.
// „Ausblenden“; zeigt seine Kinder (Verbindung und Messwerte) in zwei Spalten, mobil untereinander.
// Startet ausgeblendet; der Zustand gilt je Browser (`technikOpen` in `preferences.ts`).
import { css, html, LitElement } from "lit";
import { setTechnikOpen, technikOpen } from "../../preferences.js";
import { StoreController, t } from "../../store.js";

const NS = "shell.devices.technik";

export class TechnikSection extends LitElement {
  static override properties = { open: { state: true } };
  static override styles = css`
    :host {
      display: block;
    }
    .head {
      display: flex;
      align-items: center;
      gap: var(--voltgate-space-3);
      margin: var(--voltgate-space-4) 0 var(--voltgate-space-3);
    }
    .head::before,
    .head::after {
      content: "";
      flex: 1;
      border-top: 1px solid var(--voltgate-color-divider);
    }
    .head::before {
      flex: 0 0 var(--voltgate-space-3);
    }
    h2 {
      margin: 0;
      font-size: var(--voltgate-font-size-hint);
      font-weight: 600;
      color: var(--voltgate-color-muted);
      text-transform: uppercase;
      letter-spacing: 0.04em;
    }
    button {
      padding: 4px 12px;
      border: 1px solid var(--voltgate-color-border);
      border-radius: var(--voltgate-radius-control);
      background: var(--voltgate-color-surface);
      color: var(--voltgate-color-text);
      font: inherit;
      font-size: var(--voltgate-font-size-hint);
      cursor: pointer;
    }
    button:focus-visible {
      outline: 3px solid var(--voltgate-color-focus-ring);
      outline-offset: 1px;
    }
    .body {
      display: grid;
      gap: var(--voltgate-space-4);
      align-items: start;
    }
    @media (min-width: 900px) {
      .body {
        grid-template-columns: 1fr 1fr;
      }
    }
  `;
  declare open: boolean;

  constructor() {
    super();
    new StoreController(this);
    this.open = technikOpen();
  }

  override render() {
    return html`<div class="head">
        <h2 id="technik-title">${t(`${NS}.title`)}</h2>
        <button
          type="button"
          aria-expanded=${this.open ? "true" : "false"}
          aria-controls="technik-body"
          @click=${this.toggle}
        >
          ${t(this.open ? `${NS}.hide` : `${NS}.show`)}
        </button>
      </div>
      <div class="body" id="technik-body" ?hidden=${!this.open}>
        ${this.open ? html`<slot></slot>` : ""}
      </div>`;
  }

  private readonly toggle = () => {
    this.open = !this.open;
    setTechnikOpen(this.open);
  };
}

customElements.define("voltgate-device-technik", TechnikSection);
