// Auswahl als Kacheln („.a-opt“, z. B. Funktion eines Geräts): Icon in der Farbe der Option und Name;
// gesperrte Kacheln sind ausgegraut und nicht wählbar. Radiogruppe, Ereignis `voltgate-change`.
import { css, html, LitElement } from "lit";
import { defineElement } from "./define.js";
import { radioStep } from "./radio-keys.js";
import { toneColor } from "./tone.js";
import "./voltgate-icon.js";

export interface TileOption {
  value: string;
  label: string;
  /** Name eines Icons */
  icon: string;
  /** Farb-Token des Icons, z. B. `consumer` */
  color?: string;
  disabled?: boolean;
}

export class VoltgateOptionTiles extends LitElement {
  static override properties = {
    options: { attribute: false },
    value: { type: String, reflect: true },
    label: { type: String },
  };
  declare options: TileOption[];
  declare value: string;
  /** Name der Gruppe für Screenreader */
  declare label: string;

  static override styles = css`
    :host {
      display: block;
    }
    [role="radiogroup"] {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(96px, 1fr));
      gap: 8px;
    }
    button {
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      gap: 4px;
      min-height: var(--voltgate-layout-touch);
      padding: 8px;
      border: 1px solid var(--voltgate-color-border);
      border-radius: var(--voltgate-radius-control);
      background: var(--voltgate-color-surface);
      color: var(--voltgate-color-text);
      font: inherit;
      font-size: var(--voltgate-font-size-label);
      text-align: left;
      cursor: pointer;
    }
    button[aria-checked="true"] {
      border-color: var(--voltgate-color-primary);
      outline: 2px solid var(--voltgate-color-tint-primary);
      font-weight: var(--voltgate-font-weight-bold);
    }
    button:disabled {
      background: var(--voltgate-color-note-bg);
      color: var(--voltgate-color-muted);
      opacity: 0.7;
      cursor: not-allowed;
    }
    button:focus-visible {
      outline: 3px solid var(--voltgate-color-focus-ring);
      outline-offset: 1px;
    }
  `;

  constructor() {
    super();
    this.options = [];
    this.value = "";
    this.label = "";
  }

  override render() {
    const enabled = this.enabledValues();
    const focusable = enabled.includes(this.value) ? this.value : enabled[0];
    return html`<div role="radiogroup" aria-label=${this.label} @keydown=${this.onKey}>
      ${this.options.map((option) => this.renderOption(option, option.value === focusable))}
    </div>`;
  }

  private renderOption(option: TileOption, focusable: boolean) {
    return html`<button
      type="button"
      role="radio"
      aria-checked=${option.value === this.value}
      tabindex=${focusable ? 0 : -1}
      ?disabled=${option.disabled === true}
      data-value=${option.value}
      @click=${() => this.select(option.value)}
    >
      <voltgate-icon
        name=${option.icon}
        size="18"
        style="color: ${toneColor(option.disabled ? "muted" : (option.color ?? "primary"))}"
      ></voltgate-icon>
      ${option.label}
    </button>`;
  }

  private enabledValues(): string[] {
    return this.options.filter((option) => !option.disabled).map((option) => option.value);
  }

  private select(value: string): void {
    const option = this.options.find((each) => each.value === value);
    if (!option || option.disabled || value === this.value) return;
    this.value = value;
    this.dispatchEvent(
      new CustomEvent("voltgate-change", { detail: { value }, bubbles: true, composed: true }),
    );
  }

  /** Pfeiltasten springen nur zwischen wählbaren Kacheln */
  private async onKey(event: KeyboardEvent): Promise<void> {
    const next = radioStep(event, this.enabledValues(), this.value);
    if (next === null) return;
    this.select(next);
    await this.updateComplete;
    this.renderRoot.querySelector<HTMLButtonElement>(`button[data-value="${next}"]`)?.focus();
  }
}

defineElement("voltgate-option-tiles", VoltgateOptionTiles);
