// Karte mit optionaler Überschrift; Inhalt über den Standard-Slot
import { css, html, LitElement, nothing } from "lit";
import { defineElement } from "./define.js";

export class VoltgateCard extends LitElement {
  static override properties = { heading: { type: String } };
  declare heading: string;

  static override styles = css`
    :host {
      display: block;
      background: var(--voltgate-color-surface);
      color: var(--voltgate-color-text);
      border: 1px solid var(--voltgate-color-border);
      border-radius: var(--voltgate-radius-lg);
      padding: var(--voltgate-space-4);
    }
    h2 {
      margin: 0 0 var(--voltgate-space-3);
      font-size: var(--voltgate-font-size-lg);
      font-weight: var(--voltgate-font-weight-bold);
    }
  `;

  constructor() {
    super();
    this.heading = "";
  }

  override render() {
    return html`${this.heading ? html`<h2>${this.heading}</h2>` : nothing}<slot></slot>`;
  }
}

defineElement("voltgate-card", VoltgateCard);
