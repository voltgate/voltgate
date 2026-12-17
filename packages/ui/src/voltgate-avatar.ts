// Rundes Bild eines Benutzers: Initialen oder ohne Initialen das Icon `user`; Farbe über `tone` (Token-Name)
import { css, html, LitElement } from "lit";
import { defineElement } from "./define.js";
import { toneColor } from "./tone.js";
import "./voltgate-icon.js";

export class VoltgateAvatar extends LitElement {
  static override properties = {
    initials: { type: String },
    size: { type: Number },
    tone: { type: String },
  };
  declare initials: string;
  /** Durchmesser in px */
  declare size: number;
  /** Farb-Token der Fläche, z. B. `primary`, `consumer`, `control-off` */
  declare tone: string;

  static override styles = css`
    :host {
      display: inline-flex;
      flex: none;
    }
    span {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      border-radius: 50%;
      color: var(--voltgate-color-on-primary);
      font-size: var(--voltgate-font-size-hint);
      font-weight: var(--voltgate-font-weight-bold);
    }
  `;

  constructor() {
    super();
    this.initials = "";
    this.size = 32;
    this.tone = "primary";
  }

  override render() {
    const size = Number(this.size) || 32;
    const style = `width:${size}px;height:${size}px;background:${toneColor(this.tone)}`;
    return html`<span style=${style} aria-hidden="true">
      ${this.initials || html`<voltgate-icon name="user" size="16"></voltgate-icon>`}
    </span>`;
  }
}

defineElement("voltgate-avatar", VoltgateAvatar);
