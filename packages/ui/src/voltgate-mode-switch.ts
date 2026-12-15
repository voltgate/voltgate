// Umschalter mit wenigen Optionen (z. B. Aus | Smart | An) als Radiogruppe; Ereignis `voltgate-change`
import { css, html, LitElement } from "lit";
import { defineElement } from "./define.js";

export interface ModeOption {
  value: string;
  label: string;
}

export class VoltgateModeSwitch extends LitElement {
  static override properties = {
    options: { attribute: false },
    value: { type: String, reflect: true },
    label: { type: String },
    disabled: { type: Boolean, reflect: true },
  };
  declare options: ModeOption[];
  declare value: string;
  /** Name der Gruppe für Screenreader */
  declare label: string;
  declare disabled: boolean;

  static override styles = css`
    :host {
      display: inline-flex;
    }
    [role="radiogroup"] {
      display: inline-flex;
      border: 1px solid var(--voltgate-color-border);
      border-radius: var(--voltgate-radius-full);
      overflow: hidden;
    }
    button {
      font: inherit;
      min-height: 36px;
      padding: 0 var(--voltgate-space-3);
      border: none;
      background: var(--voltgate-color-surface);
      color: var(--voltgate-color-text);
      cursor: pointer;
    }
    button + button {
      border-left: 1px solid var(--voltgate-color-border);
    }
    button[aria-checked="true"] {
      background: var(--voltgate-color-primary);
      color: var(--voltgate-color-on-primary);
    }
    button:focus-visible {
      outline: 2px solid var(--voltgate-color-primary);
      outline-offset: -4px;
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
    return html`<div role="radiogroup" aria-label=${this.label} @keydown=${this.onKey}>
      ${this.options.map((option) => {
        const checked = option.value === this.value;
        return html`<button
          role="radio"
          aria-checked=${checked}
          tabindex=${checked ? 0 : -1}
          ?disabled=${this.disabled}
          data-value=${option.value}
          @click=${() => this.select(option.value)}
        >
          ${option.label}
        </button>`;
      })}
    </div>`;
  }

  private select(value: string): void {
    if (this.disabled || value === this.value) return;
    this.value = value;
    this.dispatchEvent(
      new CustomEvent("voltgate-change", { detail: { value }, bubbles: true, composed: true }),
    );
  }

  /** Pfeiltasten wählen die nächste bzw. vorige Option, wie bei Radiogruppen üblich */
  private async onKey(event: KeyboardEvent): Promise<void> {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
    if (step === undefined || this.options.length === 0) return;
    event.preventDefault();
    const index = this.options.findIndex((option) => option.value === this.value);
    const next = this.options[(index + step + this.options.length) % this.options.length];
    if (!next) return;
    this.select(next.value);
    await this.updateComplete;
    this.renderRoot.querySelector<HTMLButtonElement>(`button[data-value="${next.value}"]`)?.focus();
  }
}

defineElement("voltgate-mode-switch", VoltgateModeSwitch);
