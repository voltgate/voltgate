// Auswahl eines Symbols aus einem Raster (z. B. Symbol eines Raums) als Radiogruppe: Klick oder
// Pfeiltasten wählen. Ereignis `voltgate-change` mit `{value}`.
import { css, html, LitElement } from "lit";
import { defineElement } from "./define.js";
import { radioStep } from "./radio-keys.js";
import "./voltgate-icon.js";

export interface IconOption {
  /** Name aus `ICON_NAMES` */
  value: string;
  /** Name für Screenreader und Tooltip */
  label: string;
}

export class VoltgateIconPicker extends LitElement {
  static override properties = {
    options: { attribute: false },
    value: { type: String, reflect: true },
    label: { type: String },
    disabled: { type: Boolean, reflect: true },
  };
  declare options: IconOption[];
  declare value: string;
  /** Name der Gruppe für Screenreader */
  declare label: string;
  declare disabled: boolean;

  static override styles = css`
    :host {
      display: block;
    }
    [role="radiogroup"] {
      display: grid;
      grid-template-columns: repeat(6, 1fr);
      gap: 8px;
    }
    button {
      height: var(--voltgate-layout-touch);
      display: flex;
      align-items: center;
      justify-content: center;
      border: 1px solid var(--voltgate-color-border);
      border-radius: var(--voltgate-radius-control);
      background: var(--voltgate-color-surface);
      color: var(--voltgate-color-text);
      cursor: pointer;
    }
    button[aria-checked="true"] {
      border-color: var(--voltgate-color-primary);
      background: var(--voltgate-color-tint-primary);
      color: var(--voltgate-color-primary);
    }
    button:focus-visible {
      outline: 3px solid var(--voltgate-color-focus-ring);
      outline-offset: 1px;
    }
    :host([disabled]) button {
      cursor: not-allowed;
      opacity: 0.6;
    }
  `;

  constructor() {
    super();
    this.options = [];
    this.value = "";
    this.label = "";
    this.disabled = false;
  }

  override render() {
    // Ohne gewählte Option ist die erste per Tab erreichbar
    const known = this.options.some((option) => option.value === this.value);
    const focusable = known ? this.value : this.options[0]?.value;
    return html`<div role="radiogroup" aria-label=${this.label} @keydown=${this.onKey}>
      ${this.options.map((option) => this.renderOption(option, option.value === focusable))}
    </div>`;
  }

  private renderOption(option: IconOption, focusable: boolean) {
    return html`<button
      type="button"
      role="radio"
      aria-checked=${option.value === this.value}
      aria-label=${option.label}
      title=${option.label}
      tabindex=${focusable ? 0 : -1}
      ?disabled=${this.disabled}
      data-value=${option.value}
      @click=${() => this.select(option.value)}
    >
      <voltgate-icon name=${option.value} size="18" stroke="1.8"></voltgate-icon>
    </button>`;
  }

  private select(value: string): void {
    if (this.disabled || value === this.value) return;
    this.value = value;
    this.dispatchEvent(
      new CustomEvent("voltgate-change", { detail: { value }, bubbles: true, composed: true }),
    );
  }

  private async onKey(event: KeyboardEvent): Promise<void> {
    const values = this.options.map((option) => option.value);
    const next = radioStep(event, values, this.value);
    if (next === null) return;
    this.select(next);
    await this.updateComplete;
    this.renderRoot.querySelector<HTMLButtonElement>(`button[data-value="${next}"]`)?.focus();
  }
}

defineElement("voltgate-icon-picker", VoltgateIconPicker);
