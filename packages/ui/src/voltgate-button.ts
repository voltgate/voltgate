// Schaltfläche; `type="submit"` sendet das umgebende Formular ab (auch über das Shadow DOM hinweg)
import { css, html, LitElement } from "lit";
import { defineElement } from "./define.js";

export type ButtonVariant = "primary" | "secondary" | "danger";

export class VoltgateButton extends LitElement {
  static override properties = {
    variant: { type: String, reflect: true },
    type: { type: String },
    disabled: { type: Boolean, reflect: true },
  };
  declare variant: ButtonVariant;
  declare type: "button" | "submit";
  declare disabled: boolean;

  static override styles = css`
    :host {
      display: inline-block;
    }
    button {
      font: inherit;
      min-height: 40px;
      padding: 0 var(--voltgate-space-4);
      border-radius: var(--voltgate-radius-md);
      border: 1px solid var(--voltgate-color-border);
      background: var(--voltgate-color-surface);
      color: var(--voltgate-color-text);
      cursor: pointer;
      width: 100%;
    }
    :host([variant="primary"]) button {
      background: var(--voltgate-color-primary);
      border-color: var(--voltgate-color-primary);
      color: var(--voltgate-color-on-primary);
    }
    :host([variant="danger"]) button {
      color: var(--voltgate-color-danger);
      border-color: var(--voltgate-color-danger);
    }
    button:disabled {
      opacity: 0.5;
      cursor: default;
    }
    button:focus-visible {
      outline: 2px solid var(--voltgate-color-primary);
      outline-offset: 2px;
    }
  `;

  constructor() {
    super();
    this.variant = "secondary";
    this.type = "button";
    this.disabled = false;
  }

  override render() {
    return html`<button ?disabled=${this.disabled} @click=${this.onClick}><slot></slot></button>`;
  }

  private onClick(): void {
    if (this.type === "submit" && !this.disabled) this.closest("form")?.requestSubmit();
  }
}

defineElement("voltgate-button", VoltgateButton);
