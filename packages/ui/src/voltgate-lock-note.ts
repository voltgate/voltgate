// Hinweis mit Schloss („.a-note“), z. B. „Nur Messen.“: Titel fett, danach der Text im Standard-Slot
import { css, html, LitElement } from "lit";
import { defineElement } from "./define.js";
import "./voltgate-icon.js";

export class VoltgateLockNote extends LitElement {
  static override properties = { heading: { type: String } };
  /** Fetter Anfang, z. B. „Nur Messen.“ */
  declare heading: string;

  static override styles = css`
    :host {
      display: flex;
      align-items: flex-start;
      gap: 10px;
      padding: 10px 12px;
      border-radius: var(--voltgate-radius-control);
      background: var(--voltgate-color-note-bg);
      color: var(--voltgate-color-muted);
      font-size: var(--voltgate-font-size-label);
      line-height: 1.45;
    }
    voltgate-icon {
      flex: none;
      margin-top: 1px;
    }
    b {
      color: var(--voltgate-color-text);
    }
  `;

  constructor() {
    super();
    this.heading = "";
  }

  override render() {
    return html`<voltgate-icon name="lock" size="16"></voltgate-icon>
      <span role="note"><b>${this.heading}</b> <slot></slot></span>`;
  }
}

defineElement("voltgate-lock-note", VoltgateLockNote);
