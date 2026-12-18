// Schaltfläche; `type="submit"` sendet das umgebende Formular ab (auch über das Shadow DOM hinweg).
// Varianten primary, secondary, danger, link; `size="sm"` für Zeilen und Kartenköpfe; `icon` vor dem Text.
// Mit `href` ein Link im Stil der Schaltfläche (Navigation, z. B. „Anmelden“ → `#/login`).
// `collapse` mit `icon`: unter 900 px nur das Icon, der Text bleibt als Name für Screenreader.
// `pressed` (`"true"`/`"false"`) macht sie zum Umschalter mit `aria-pressed` (z. B. „Favorit“).
import { css, html, LitElement, nothing } from "lit";
import { defineElement } from "./define.js";
import "./voltgate-icon.js";

export type ButtonVariant = "primary" | "secondary" | "danger" | "link";
export type ButtonSize = "md" | "sm";

export class VoltgateButton extends LitElement {
  static override properties = {
    variant: { type: String, reflect: true },
    size: { type: String, reflect: true },
    icon: { type: String },
    type: { type: String },
    href: { type: String },
    disabled: { type: Boolean, reflect: true },
    collapse: { type: Boolean, reflect: true },
    pressed: { type: String },
  };
  declare variant: ButtonVariant;
  declare size: ButtonSize;
  /** Name eines Icons aus `voltgate-icon` */
  declare icon: string;
  declare type: "button" | "submit";
  /** Ziel des Links; ohne `href` eine Schaltfläche */
  declare href: string;
  declare disabled: boolean;
  /** Mobil nur das Icon zeigen (Seitenkopf mit mehreren Aktionen) */
  declare collapse: boolean;
  /** Umschalter: `"true"`/`"false"` als `aria-pressed`; leer = normale Schaltfläche */
  declare pressed: string;

  static override styles = css`
    :host {
      display: inline-block;
    }
    button,
    a {
      display: inline-flex;
      box-sizing: border-box;
      align-items: center;
      justify-content: center;
      gap: 6px;
      width: 100%;
      padding: 7px 12px;
      border-radius: var(--voltgate-radius-control);
      border: 1px solid var(--voltgate-color-border);
      background: var(--voltgate-color-surface);
      color: var(--voltgate-color-text);
      font: inherit;
      font-size: var(--voltgate-font-size-control);
      font-weight: var(--voltgate-font-weight-bold);
      line-height: 1.3;
      white-space: nowrap;
      text-decoration: none;
      cursor: pointer;
    }
    :host([variant="primary"]) :is(button, a) {
      background: var(--voltgate-color-primary);
      border-color: var(--voltgate-color-primary);
      color: var(--voltgate-color-on-primary);
    }
    :host([variant="danger"]) :is(button, a) {
      color: var(--voltgate-color-danger);
      border-color: var(--voltgate-color-danger-border);
    }
    :host([variant="link"]) :is(button, a) {
      border-color: transparent;
      background: none;
      color: var(--voltgate-color-primary);
      padding-inline: 6px;
    }
    :host([size="sm"]) :is(button, a) {
      padding: 4px 9px;
      font-size: var(--voltgate-font-size-label);
    }
    button:disabled {
      opacity: 0.5;
      cursor: default;
    }
    button:focus-visible,
    a:focus-visible {
      outline: 3px solid var(--voltgate-color-focus-ring);
      outline-offset: 1px;
    }
    @media (pointer: coarse) {
      button,
      a {
        min-height: var(--voltgate-layout-touch);
      }
    }
    @media (max-width: 899px) {
      :host([collapse]) .label {
        position: absolute;
        width: 1px;
        height: 1px;
        overflow: hidden;
        clip-path: inset(50%);
        white-space: nowrap;
      }
      :host([collapse]) :is(button, a) {
        padding-inline: 8px;
      }
    }
  `;

  constructor() {
    super();
    this.variant = "secondary";
    this.size = "md";
    this.icon = "";
    this.type = "button";
    this.href = "";
    this.disabled = false;
    this.collapse = false;
    this.pressed = "";
  }

  override render() {
    const icon = this.icon
      ? html`<voltgate-icon name=${this.icon} size="15"></voltgate-icon>`
      : nothing;
    const label = html`<span class="label"><slot></slot></span>`;
    if (this.href) return html`<a href=${this.href}>${icon}${label}</a>`;
    const pressed = this.pressed || nothing;
    return html`<button ?disabled=${this.disabled} aria-pressed=${pressed} @click=${this.onClick}>
      ${icon}${label}
    </button>`;
  }

  private onClick(): void {
    if (this.type === "submit" && !this.disabled) this.closest("form")?.requestSubmit();
  }
}

defineElement("voltgate-button", VoltgateButton);
