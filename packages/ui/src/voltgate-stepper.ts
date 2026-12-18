// Zähler „− n +“ (z. B. Anzahl Etagen) mit `min` und `max`. Die Zahl ist ein `spinbutton`: Pfeiltasten
// zählen, Pos1/Ende springen an die Grenzen. Ereignis `voltgate-change` mit `{value}`.
import { css, html, LitElement } from "lit";
import { defineElement } from "./define.js";
import { uiTexts } from "./texts.js";
import "./voltgate-icon.js";

const KEY_STEPS: Record<string, number> = {
  ArrowUp: 1,
  ArrowRight: 1,
  ArrowDown: -1,
  ArrowLeft: -1,
};

export class VoltgateStepper extends LitElement {
  static override properties = {
    value: { type: Number, reflect: true },
    min: { type: Number },
    max: { type: Number },
    label: { type: String },
    disabled: { type: Boolean, reflect: true },
  };
  declare value: number;
  declare min: number;
  declare max: number;
  /** Name für Screenreader */
  declare label: string;
  declare disabled: boolean;

  static override styles = css`
    :host {
      display: inline-flex;
      vertical-align: middle;
    }
    .step {
      display: inline-flex;
      align-items: stretch;
      border: 1px solid var(--voltgate-color-border);
      border-radius: var(--voltgate-radius-control);
      overflow: hidden;
      background: var(--voltgate-color-surface);
    }
    button {
      display: flex;
      align-items: center;
      padding: 4px 10px;
      border: none;
      background: none;
      color: var(--voltgate-color-muted);
      cursor: pointer;
    }
    button:disabled {
      cursor: not-allowed;
      opacity: 0.4;
    }
    [role="spinbutton"] {
      min-width: 2ch;
      padding: 4px 14px;
      border-left: 1px solid var(--voltgate-color-border);
      border-right: 1px solid var(--voltgate-color-border);
      font-size: var(--voltgate-font-size-md);
      font-weight: var(--voltgate-font-weight-bold);
      text-align: center;
      color: var(--voltgate-color-text);
    }
    button:focus-visible,
    [role="spinbutton"]:focus-visible {
      outline: 3px solid var(--voltgate-color-focus-ring);
      outline-offset: -3px;
    }
    /* Touch: Knöpfe mindestens 40 px */
    @media (pointer: coarse) {
      button {
        min-width: var(--voltgate-layout-touch);
        min-height: var(--voltgate-layout-touch);
        justify-content: center;
      }
      [role="spinbutton"] {
        display: flex;
        align-items: center;
      }
    }
  `;

  constructor() {
    super();
    this.value = 0;
    this.min = 0;
    this.max = 99;
    this.label = "";
    this.disabled = false;
  }

  override render() {
    const texts = uiTexts();
    return html`<span class="step">
      ${this.renderButton(-1, "minus", texts.decrease, this.value <= this.min)}
      <span
        role="spinbutton"
        tabindex=${this.disabled ? -1 : 0}
        aria-label=${this.label}
        aria-valuenow=${this.value}
        aria-valuemin=${this.min}
        aria-valuemax=${this.max}
        aria-disabled=${this.disabled ? "true" : "false"}
        @keydown=${this.onKey}
        >${this.value}</span
      >
      ${this.renderButton(1, "plus", texts.increase, this.value >= this.max)}
    </span>`;
  }

  private renderButton(step: number, icon: string, label: string, atLimit: boolean) {
    return html`<button
      type="button"
      aria-label=${label}
      data-step=${step}
      ?disabled=${this.disabled || atLimit}
      @click=${() => this.change(this.value + step)}
    >
      <voltgate-icon name=${icon} size="14" stroke="2"></voltgate-icon>
    </button>`;
  }

  private onKey(event: KeyboardEvent): void {
    const step = KEY_STEPS[event.key];
    const target =
      step !== undefined
        ? this.value + step
        : ({ Home: this.min, End: this.max } as Record<string, number>)[event.key];
    if (target === undefined) return;
    event.preventDefault();
    this.change(target);
  }

  /** Setzt den Wert innerhalb der Grenzen und meldet nur echte Änderungen */
  private change(next: number): void {
    const value = Math.min(this.max, Math.max(this.min, next));
    if (this.disabled || value === this.value) return;
    this.value = value;
    this.dispatchEvent(
      new CustomEvent("voltgate-change", { detail: { value }, bubbles: true, composed: true }),
    );
  }
}

defineElement("voltgate-stepper", VoltgateStepper);
