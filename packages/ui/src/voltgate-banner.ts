// Hinweisleiste über einer Seite, z. B. „Regelung pausiert“ (info, warning, danger): getönte Fläche mit Rand,
// Slot `icon` links und `actions` rechts; `role` je nach Dringlichkeit
import { css, html, LitElement } from "lit";
import { defineElement } from "./define.js";

export type BannerVariant = "info" | "warning" | "danger";

export class VoltgateBanner extends LitElement {
  static override properties = { variant: { type: String, reflect: true } };
  declare variant: BannerVariant;

  static override styles = css`
    :host {
      display: flex;
      align-items: center;
      gap: 12px;
      padding: 10px 14px;
      border: 1px solid var(--voltgate-color-info-border);
      border-radius: var(--voltgate-radius-md);
      background: var(--voltgate-color-info-bg);
      color: var(--voltgate-color-text);
      font-size: var(--voltgate-font-size-control);
    }
    :host([variant="warning"]) {
      border-color: var(--voltgate-color-warning-border);
      background: var(--voltgate-color-warning-bg);
    }
    :host([variant="danger"]) {
      border-color: var(--voltgate-color-danger-border);
      background: var(--voltgate-color-danger-subtle);
    }
    .icon {
      display: contents;
      color: var(--voltgate-color-primary);
    }
    :host([variant="warning"]) .icon {
      color: var(--voltgate-color-warning);
    }
    :host([variant="danger"]) .icon {
      color: var(--voltgate-color-danger);
    }
    .text {
      flex: 1;
      min-width: 0;
    }
    .actions {
      margin-left: auto;
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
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
    return html`<span class="icon"><slot name="icon"></slot></span>
      <div class="text"><slot></slot></div>
      <span class="actions"><slot name="actions"></slot></span>`;
  }
}

defineElement("voltgate-banner", VoltgateBanner);
