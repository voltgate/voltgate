// Karte mit optionaler Überschrift; Inhalt über den Standard-Slot, Aktionen rechts im Kopf über den Slot `actions`.
// `fill`: füllt die Höhe des Elternelements und stapelt den Inhalt, z. B. für gleich hohe Karten einer Zeile
import { css, html, LitElement } from "lit";
import { defineElement } from "./define.js";

export class VoltgateCard extends LitElement {
  static override properties = {
    heading: { type: String },
    fill: { type: Boolean, reflect: true },
    hasActions: { state: true },
  };
  declare heading: string;
  declare fill: boolean;
  declare hasActions: boolean;

  static override styles = css`
    :host {
      display: block;
      box-sizing: border-box;
      min-width: 0;
      background: var(--voltgate-color-surface);
      color: var(--voltgate-color-text);
      border: 1px solid var(--voltgate-color-border);
      border-radius: var(--voltgate-radius-md);
      padding: 14px 16px;
    }
    :host([fill]) {
      display: flex;
      flex-direction: column;
      height: 100%;
    }
    /* Gleich hoch mit und ohne Umschalter im Kopf (voltgate-mode-switch size="sm") */
    :host([fill]) .head {
      min-height: 28px;
    }
    .head {
      display: flex;
      align-items: center;
      gap: 10px;
      margin-bottom: 10px;
    }
    .head[hidden] {
      display: none;
    }
    h2 {
      margin: 0;
      font-size: var(--voltgate-font-size-card-title);
      font-weight: var(--voltgate-font-weight-bold);
    }
    .actions {
      margin-left: auto;
      display: flex;
      gap: 8px;
      align-items: center;
      font-size: var(--voltgate-font-size-label);
      color: var(--voltgate-color-muted);
    }
    @media (max-width: 899px) {
      :host {
        padding: 12px 13px;
      }
    }
  `;

  constructor() {
    super();
    this.heading = "";
    this.fill = false;
    this.hasActions = false;
  }

  override render() {
    return html`<div class="head" ?hidden=${!this.heading && !this.hasActions}>
        ${this.heading ? html`<h2>${this.heading}</h2>` : ""}
        <span class="actions"><slot name="actions" @slotchange=${this.onActions}></slot></span>
      </div>
      <slot></slot>`;
  }

  private onActions(event: Event): void {
    this.hasActions = (event.target as HTMLSlotElement).assignedNodes().length > 0;
  }
}

defineElement("voltgate-card", VoltgateCard);
