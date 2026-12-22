// Modus als runde Symbol-Knöpfe in einer Pille (wie die Modus-Knöpfe von evcc, z. B. ⏻ An und ☀ Smart):
// Der Knopf des gewählten Modus ist gefüllt; ein Klick auf ihn wählt `offValue` (Aus), ein Klick auf einen
// anderen dessen Modus. Ohne gefüllten Knopf gilt `offValue`. Ereignis `voltgate-change` mit `{value}`.
import { css, html, LitElement } from "lit";
import { defineElement } from "./define.js";
import "./voltgate-icon.js";

export interface IconModeOption {
  value: string;
  /** Name des Knopfs für Screenreader und Tooltip */
  label: string;
  /** Name eines Icons aus `voltgate-icon` */
  icon: string;
}

/** Modi eines Verbrauchers mit Knopf (wie bei evcc); ohne gefüllten Knopf ist er aus (`off`) */
export const CONSUMER_MODE_BUTTONS = [
  { value: "on", icon: "power" },
  { value: "smart", icon: "sun" },
] as const;

export type ConsumerModeButton = (typeof CONSUMER_MODE_BUTTONS)[number]["value"];

/** Knöpfe ⏻ (An) und ☀ (Smart) mit ihren Namen, z. B. `core.control.mode.<modus>` */
export function consumerModeButtons(label: (mode: ConsumerModeButton) => string): IconModeOption[] {
  return CONSUMER_MODE_BUTTONS.map(({ value, icon }) => ({ value, icon, label: label(value) }));
}

export class VoltgateModeButtons extends LitElement {
  static override properties = {
    options: { attribute: false },
    value: { type: String, reflect: true },
    offValue: { type: String, attribute: "off-value" },
    label: { type: String },
    disabled: { type: Boolean, reflect: true },
  };
  declare options: IconModeOption[];
  declare value: string;
  /** Modus, wenn kein Knopf gefüllt ist (Standard `off`) */
  declare offValue: string;
  /** Name der Gruppe für Screenreader */
  declare label: string;
  declare disabled: boolean;

  static override styles = css`
    :host {
      display: inline-flex;
    }
    [role="group"] {
      display: inline-flex;
      gap: 2px;
      padding: 3px;
      border: 1px solid var(--voltgate-color-border);
      border-radius: var(--voltgate-radius-full);
    }
    button {
      display: inline-grid;
      place-items: center;
      width: 28px;
      height: 28px;
      padding: 0;
      border: none;
      border-radius: var(--voltgate-radius-full);
      background: transparent;
      color: var(--voltgate-color-text);
      cursor: pointer;
      transition:
        color 0.2s,
        background-color 0.2s;
    }
    button:hover:not(:disabled) {
      color: var(--voltgate-color-muted);
    }
    button[aria-pressed="true"],
    button[aria-pressed="true"]:hover:not(:disabled) {
      background: var(--voltgate-color-text);
      color: var(--voltgate-color-surface);
    }
    button:focus-visible {
      outline: 3px solid var(--voltgate-color-focus-ring);
      outline-offset: 1px;
    }
    button:disabled {
      cursor: not-allowed;
      opacity: 0.6;
    }
    @media (pointer: coarse) {
      button {
        width: 36px;
        height: 36px;
      }
    }
  `;

  constructor() {
    super();
    this.options = [];
    this.value = "";
    this.offValue = "off";
    this.label = "";
    this.disabled = false;
  }

  override render() {
    return html`<div role="group" aria-label=${this.label}>
      ${this.options.map((option) => {
        const pressed = option.value === this.value;
        return html`<button
          type="button"
          aria-pressed=${pressed ? "true" : "false"}
          aria-label=${option.label}
          title=${option.label}
          data-value=${option.value}
          ?disabled=${this.disabled}
          @click=${() => this.press(option.value)}
        >
          <voltgate-icon name=${option.icon} size="16" stroke="2.2"></voltgate-icon>
        </button>`;
      })}
    </div>`;
  }

  /** Gefüllter Knopf schaltet aus, sonst auf seinen Modus */
  private press(value: string): void {
    if (this.disabled) return;
    this.value = value === this.value ? this.offValue : value;
    this.dispatchEvent(
      new CustomEvent("voltgate-change", {
        detail: { value: this.value },
        bubbles: true,
        composed: true,
      }),
    );
  }
}

defineElement("voltgate-mode-buttons", VoltgateModeButtons);
