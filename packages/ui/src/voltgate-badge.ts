// Kleines Etikett für Status und Stufen: getönte Fläche ohne Rand (neutral, info, success, warning, danger, consumer,
// smart = Modus Smart in der Farbe der Modus-Knöpfe)
import { css, html, LitElement } from "lit";
import { defineElement } from "./define.js";

export type BadgeVariant =
  "neutral" | "info" | "success" | "warning" | "danger" | "consumer" | "smart";

export class VoltgateBadge extends LitElement {
  static override properties = { variant: { type: String, reflect: true } };
  declare variant: BadgeVariant;

  static override styles = css`
    :host {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 2px 8px;
      border-radius: var(--voltgate-radius-full);
      background: var(--voltgate-color-neutral-subtle);
      color: var(--voltgate-color-muted);
      font-size: var(--voltgate-font-size-badge);
      font-weight: var(--voltgate-font-weight-bold);
      line-height: 1.45;
      white-space: nowrap;
    }
    :host([variant="info"]) {
      background: var(--voltgate-color-tint-primary);
      color: var(--voltgate-color-primary);
    }
    :host([variant="success"]) {
      background: var(--voltgate-color-success-subtle);
      color: var(--voltgate-color-success);
    }
    :host([variant="warning"]) {
      background: var(--voltgate-color-warning-subtle);
      color: var(--voltgate-color-warning);
    }
    :host([variant="danger"]) {
      background: var(--voltgate-color-danger-subtle);
      color: var(--voltgate-color-danger);
    }
    :host([variant="consumer"]) {
      background: var(--voltgate-color-consumer-subtle);
      color: var(--voltgate-color-consumer);
    }
    :host([variant="smart"]) {
      background: var(--voltgate-color-smart-subtle);
      color: var(--voltgate-color-smart);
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
