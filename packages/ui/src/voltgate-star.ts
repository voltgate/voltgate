// Stern für Favoriten (Entwurf A, `star()`): gefüllt in `pv`, sonst Umriss in `muted`. Als Knopf mit
// `aria-pressed` schaltet ein Klick und meldet `voltgate-change` mit `{pressed}`; mit `static` nur das
// Symbol (z. B. in einem `voltgate-button` „Favorit“, der selbst schaltet).
import { css, html, LitElement, nothing } from "lit";
import { defineElement } from "./define.js";
import { iconParts } from "./voltgate-icon.js";

export class VoltgateStar extends LitElement {
  static override properties = {
    pressed: { type: Boolean, reflect: true },
    label: { type: String },
    size: { type: Number },
    static: { type: Boolean, reflect: true },
  };
  declare pressed: boolean;
  /** Name für Screenreader (z. B. „Favorit: Wallbox“) */
  declare label: string;
  /** Kantenlänge in px (14 Tabellenkopf, 15 Knopf, 16 Zeile) */
  declare size: number;
  /** Nur das Symbol, ohne eigenen Knopf */
  declare static: boolean;

  static override styles = css`
    :host {
      display: inline-flex;
      vertical-align: middle;
      color: var(--voltgate-color-muted);
    }
    :host([pressed]) {
      color: var(--voltgate-color-pv);
    }
    button {
      display: inline-grid;
      place-items: center;
      min-width: 28px;
      min-height: 28px;
      padding: 0;
      border: none;
      border-radius: var(--voltgate-radius-control);
      background: none;
      color: inherit;
      cursor: pointer;
    }
    button:hover {
      background: var(--voltgate-color-surface-sunken);
    }
    button:focus-visible {
      outline: 3px solid var(--voltgate-color-focus-ring);
      outline-offset: 1px;
    }
    @media (pointer: coarse) {
      button {
        min-width: var(--voltgate-layout-touch);
        min-height: var(--voltgate-layout-touch);
      }
    }
    svg {
      display: block;
    }
  `;

  constructor() {
    super();
    this.pressed = false;
    this.label = "";
    this.size = 16;
    this.static = false;
  }

  override render() {
    if (this.static) return this.renderIcon();
    return html`<button
      type="button"
      aria-pressed=${this.pressed ? "true" : "false"}
      aria-label=${this.label || nothing}
      @click=${this.onClick}
    >
      ${this.renderIcon()}
    </button>`;
  }

  private renderIcon() {
    const size = this.size;
    return html`<svg
      width=${size}
      height=${size}
      viewBox="0 0 24 24"
      fill=${this.pressed ? "currentColor" : "none"}
      stroke="currentColor"
      stroke-width="2"
      stroke-linejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      ${iconParts("star")}
    </svg>`;
  }

  /** Schaltet und meldet den neuen Stand; der Klick geht nicht an umgebende Links oder Zeilen */
  private onClick(event: Event): void {
    event.preventDefault();
    event.stopPropagation();
    this.pressed = !this.pressed;
    this.dispatchEvent(
      new CustomEvent("voltgate-change", {
        detail: { pressed: this.pressed },
        bubbles: true,
        composed: true,
      }),
    );
  }
}

defineElement("voltgate-star", VoltgateStar);
