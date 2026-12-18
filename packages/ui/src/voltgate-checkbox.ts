// Kästchen mit Beschriftung im Standard-Slot (`role="checkbox"`, auch Zwischenzustand `mixed`, z. B.
// „ganzer Raum“). Klick und Leertaste schalten, Ereignis `voltgate-change` mit `{checked}`; aus dem
// Zwischenzustand wird angehakt.
import { css, html, LitElement } from "lit";
import { defineElement } from "./define.js";
import "./voltgate-icon.js";

export class VoltgateCheckbox extends LitElement {
  static override properties = {
    checked: { type: Boolean, reflect: true },
    indeterminate: { type: Boolean, reflect: true },
    disabled: { type: Boolean, reflect: true },
  };
  declare checked: boolean;
  /** Zwischenzustand („teilweise“), angezeigt statt `checked` */
  declare indeterminate: boolean;
  declare disabled: boolean;

  static override styles = css`
    :host {
      display: inline-flex;
      vertical-align: middle;
    }
    .box-row {
      display: inline-flex;
      align-items: center;
      gap: var(--voltgate-space-2);
      min-height: 24px;
      cursor: pointer;
      border-radius: var(--voltgate-radius-control);
    }
    .box-row:focus-visible {
      outline: 3px solid var(--voltgate-color-focus-ring);
      outline-offset: 2px;
    }
    .box {
      display: inline-grid;
      place-items: center;
      flex: none;
      width: 18px;
      height: 18px;
      border: 1.5px solid var(--voltgate-color-checkbox-border);
      border-radius: 5px;
      background: var(--voltgate-color-surface);
      color: var(--voltgate-color-on-primary);
    }
    [aria-checked="true"] .box,
    [aria-checked="mixed"] .box {
      border-color: var(--voltgate-color-primary);
      background: var(--voltgate-color-primary);
    }
    :host([disabled]) .box-row {
      cursor: not-allowed;
      opacity: 0.5;
    }
    @media (pointer: coarse) {
      .box-row {
        min-height: var(--voltgate-layout-touch);
      }
    }
  `;

  constructor() {
    super();
    this.checked = false;
    this.indeterminate = false;
    this.disabled = false;
    // Klick auf das ganze Element (auch `el.click()` aus Shell und Tests)
    this.addEventListener("click", () => this.toggle());
  }

  override render() {
    const state = this.indeterminate ? "mixed" : this.checked ? "true" : "false";
    return html`<span
      class="box-row"
      role="checkbox"
      tabindex=${this.disabled ? -1 : 0}
      aria-checked=${state}
      aria-disabled=${this.disabled ? "true" : "false"}
      @keydown=${this.onKey}
      ><span class="box" aria-hidden="true">${this.renderMark(state)}</span><slot></slot
    ></span>`;
  }

  private renderMark(state: string) {
    if (state === "false") return "";
    const name = state === "mixed" ? "minus" : "check";
    return html`<voltgate-icon name=${name} size="12" stroke="3"></voltgate-icon>`;
  }

  private onKey(event: KeyboardEvent): void {
    if (event.key !== " ") return;
    event.preventDefault();
    this.toggle();
  }

  private toggle(): void {
    if (this.disabled) return;
    this.checked = this.indeterminate ? true : !this.checked;
    this.indeterminate = false;
    this.dispatchEvent(
      new CustomEvent("voltgate-change", {
        detail: { checked: this.checked },
        bubbles: true,
        composed: true,
      }),
    );
  }
}

defineElement("voltgate-checkbox", VoltgateCheckbox);
