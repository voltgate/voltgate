// Schalter 36×20 (`role="switch"`); Leertaste und Enter schalten, Ereignis `voltgate-change` mit `{checked}`
import { css, html, LitElement } from "lit";
import { ifDefined } from "lit/directives/if-defined.js";
import { defineElement } from "./define.js";

export class VoltgateToggle extends LitElement {
  static override properties = {
    checked: { type: Boolean, reflect: true },
    disabled: { type: Boolean, reflect: true },
    label: { type: String },
  };
  declare checked: boolean;
  declare disabled: boolean;
  /** Name für Screenreader, falls kein sichtbarer Text daneben steht */
  declare label: string;

  static override styles = css`
    :host {
      display: inline-flex;
      vertical-align: middle;
      flex: none;
    }
    .switch {
      position: relative;
      display: inline-block;
      width: 36px;
      height: 20px;
      border-radius: var(--voltgate-radius-full);
      background: var(--voltgate-color-control-off);
      cursor: pointer;
    }
    .switch::after {
      content: "";
      position: absolute;
      left: 2px;
      top: 2px;
      width: 16px;
      height: 16px;
      border-radius: 50%;
      background: var(--voltgate-color-knob);
      transition: left 120ms ease;
    }
    .switch[aria-checked="true"] {
      background: var(--voltgate-color-primary);
    }
    .switch[aria-checked="true"]::after {
      left: 18px;
    }
    .switch:focus-visible {
      outline: 3px solid var(--voltgate-color-focus-ring);
      outline-offset: 1px;
    }
    :host([disabled]) .switch {
      cursor: not-allowed;
      opacity: 0.5;
    }
    /* Touch: Trefferfläche 40 px hoch, der Schalter bleibt gleich groß */
    @media (pointer: coarse) {
      :host {
        min-height: var(--voltgate-layout-touch);
        align-items: center;
      }
    }
  `;

  constructor() {
    super();
    this.checked = false;
    this.disabled = false;
    this.label = "";
    // Klick auf das ganze Element (auch `el.click()` aus Shell und Tests)
    this.addEventListener("click", () => this.toggle());
  }

  override render() {
    return html`<span
      class="switch"
      role="switch"
      tabindex=${this.disabled ? -1 : 0}
      aria-checked=${this.checked ? "true" : "false"}
      aria-disabled=${this.disabled ? "true" : "false"}
      aria-label=${ifDefined(this.label || undefined)}
      @keydown=${this.onKey}
    ></span>`;
  }

  private onKey(event: KeyboardEvent): void {
    if (event.key !== " " && event.key !== "Enter") return;
    event.preventDefault();
    this.toggle();
  }

  private toggle(): void {
    if (this.disabled) return;
    this.checked = !this.checked;
    this.dispatchEvent(
      new CustomEvent("voltgate-change", {
        detail: { checked: this.checked },
        bubbles: true,
        composed: true,
      }),
    );
  }
}

defineElement("voltgate-toggle", VoltgateToggle);
