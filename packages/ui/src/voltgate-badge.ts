// Kleines Etikett für Status und Stufen (neutral, info, success, warning, danger)
import { css, html, LitElement } from "lit";
import { defineElement } from "./define.js";

export type BadgeVariant = "neutral" | "info" | "success" | "warning" | "danger";

export class VoltgateBadge extends LitElement {
  static override properties = { variant: { type: String, reflect: true } };
  declare variant: BadgeVariant;

  static override styles = css`
    :host {
      --badge-color: var(--voltgate-color-muted);
      display: inline-block;
      padding: 0 var(--voltgate-space-2);
      border-radius: var(--voltgate-radius-full);
      border: 1px solid var(--badge-color);
      color: var(--badge-color);
      font-size: var(--voltgate-font-size-sm);
      line-height: 1.6;
    }
    :host([variant="info"]) {
      --badge-color: var(--voltgate-color-primary);
    }
    :host([variant="success"]) {
      --badge-color: var(--voltgate-color-success);
    }
    :host([variant="warning"]) {
      --badge-color: var(--voltgate-color-warning);
    }
    :host([variant="danger"]) {
      --badge-color: var(--voltgate-color-danger);
    }
  `;

  constructor() {
    super();
    this.variant = "neutral";
  }

  override render() {
    return html`<slot></slot>`;
  }
}

defineElement("voltgate-badge", VoltgateBadge);
