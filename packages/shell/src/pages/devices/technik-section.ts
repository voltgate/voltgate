// Bereich „Technik“ unter den Spalten des Gerätedetails (Entwurf F): Linie, Überschrift mit
// Erklärung und „Einblenden“ bzw. „Ausblenden“; zeigt seine Kinder (Verbindung samt Befehlen und
// Messwerte) in zwei Spalten, mobil untereinander.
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
      margin-top: var(--voltgate-space-3);
      padding-top: var(--voltgate-space-5);
      border-top: 1px solid var(--voltgate-color-border);
    }
    .head {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      align-items: baseline;
      gap: var(--voltgate-space-3);
      margin-bottom: var(--voltgate-space-4);
    }
    h2 {
      margin: 0;
      font-size: 18px;
      font-weight: 700;
    }
    .hint {
      margin: var(--voltgate-space-0-5) 0 0;
      font-size: var(--voltgate-font-size-sm);
      color: var(--voltgate-color-muted);
    }
    button {
      min-height: 36px;
      padding: 0 var(--voltgate-space-3);
      border: 1px solid var(--voltgate-color-border);
      border-radius: var(--voltgate-radius-control);
      background: var(--voltgate-color-surface);
      color: var(--voltgate-color-text);
      font: inherit;
      font-size: var(--voltgate-font-size-sm);
      font-weight: 600;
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
        grid-template-columns: minmax(0, 1.35fr) minmax(0, 1fr);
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
        <div>
          <h2 id="technik-title">${t(`${NS}.title`)}</h2>
          <p class="hint">${t(`${NS}.hint`)}</p>
        </div>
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
