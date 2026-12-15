// Hinweisleiste über einer Seite, z. B. „dry-run aktiv“ (info, warning, danger); `role` je nach Dringlichkeit
import { css, html, LitElement } from "lit";
import { defineElement } from "./define.js";

export type BannerVariant = "info" | "warning" | "danger";

export class VoltgateBanner extends LitElement {
  static override properties = { variant: { type: String, reflect: true } };
  declare variant: BannerVariant;

  static override styles = css`
    :host {
      --banner-color: var(--voltgate-color-primary);
      display: block;
      padding: var(--voltgate-space-2) var(--voltgate-space-3);
      border-left: 4px solid var(--banner-color);
      border-radius: var(--voltgate-radius-md);
      background: var(--voltgate-color-surface);
      color: var(--voltgate-color-text);
    }
    :host([variant="warning"]) {
      --banner-color: var(--voltgate-color-warning);
    }
    :host([variant="danger"]) {
      --banner-color: var(--voltgate-color-danger);
    }
  `;

  constructor() {
    super();
    this.variant = "info";
  }

  override connectedCallback(): void {
    super.connectedCallback();
    if (!this.hasAttribute("role")) this.setAttribute("role", "status");
  }

  override render() {
    return html`<slot></slot>`;
  }
}

defineElement("voltgate-banner", VoltgateBanner);
