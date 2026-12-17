// Chip (Filter oder Reihe): Rolle `button` mit `aria-pressed` am Host; Leertaste und Enter lösen
// einen Klick aus. Den Zustand setzt der Nutzer des Elements über `selected`.
import { css, html, LitElement, type PropertyValues } from "lit";
import { defineElement } from "./define.js";
import { toneColor } from "./tone.js";

export class VoltgateChip extends LitElement {
  static override properties = {
    selected: { type: Boolean, reflect: true },
    color: { type: String, reflect: true },
  };
  declare selected: boolean;
  /** Token-Name ohne Präfix (z. B. `pv`): Rand und Text in der Farbe, Fläche `surface` */
  declare color: string;

  static override styles = css`
    :host {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 4px 11px;
      border: 1px solid var(--voltgate-color-border);
      border-radius: var(--voltgate-radius-full);
      background: var(--voltgate-color-surface);
      color: var(--voltgate-color-text);
      font-size: var(--voltgate-font-size-meta);
      line-height: 1.45;
      white-space: nowrap;
      cursor: pointer;
      user-select: none;
    }
    :host([selected]) {
      border-color: var(--voltgate-color-primary);
      background: var(--voltgate-color-tint-primary);
      color: var(--voltgate-color-primary);
      font-weight: 600;
    }
    :host([selected][color]) {
      border-color: var(--chip-color);
      background: var(--voltgate-color-surface);
      color: var(--chip-color);
    }
    :host(:focus-visible) {
      outline: 3px solid var(--voltgate-color-focus-ring);
      outline-offset: 1px;
    }
  `;

  constructor() {
    super();
    this.selected = false;
    this.color = "";
    this.addEventListener("keydown", (event) => this.onKey(event));
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this.setAttribute("role", "button");
    if (!this.hasAttribute("tabindex")) this.tabIndex = 0;
  }

  protected override updated(changed: PropertyValues<this>): void {
    if (changed.has("selected")) this.setAttribute("aria-pressed", String(this.selected));
    if (changed.has("color")) this.style.setProperty("--chip-color", toneColor(this.color));
  }

  override render() {
    return html`<slot></slot>`;
  }

  private onKey(event: KeyboardEvent): void {
    if (event.key !== " " && event.key !== "Enter") return;
    event.preventDefault();
    this.click();
  }
}

defineElement("voltgate-chip", VoltgateChip);
