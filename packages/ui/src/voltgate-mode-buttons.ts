// Modus als Symbol-Knöpfe in einer Pille, z. B. ⏻ An und ☀ Smart: Der Knopf des gewählten Modus ist
// breiter und zeigt ihn als Wort in seiner Farbe (`tone`); ein Klick auf ihn wählt `offValue` (Aus), ein
// Klick auf einen anderen dessen Modus. Bei `offValue` ist kein Knopf gedrückt, der mit `offLabel` zeigt
// dann dieses Wort in Grau. Unter 1100 px Breite entfällt das Wort, die Farbe bleibt. Ereignis
// `voltgate-change` mit `{value}`.
import { css, html, LitElement, nothing } from "lit";
import { defineElement } from "./define.js";
import { toneColor } from "./tone.js";
import "./voltgate-icon.js";

export interface IconModeOption {
  value: string;
  /** Name des Knopfs für Screenreader und Tooltip */
  label: string;
  /** Name eines Icons aus `voltgate-icon` */
  icon: string;
  /** Farbe des gewählten Knopfs: Farb-Token mit der Tönung `<tone>-subtle`; ohne Angabe in Textfarbe */
  tone?: string;
  /** Wort auf diesem Knopf, solange `offValue` gilt, z. B. „Aus“ */
  offLabel?: string;
}

/** Modi eines Verbrauchers mit Knopf; ist keiner gedrückt, ist er aus (`off`) */
export const CONSUMER_MODE_BUTTONS = [
  { value: "on", icon: "power", tone: "success" },
  { value: "smart", icon: "sun", tone: "smart" },
] as const;

export type ConsumerModeButton = (typeof CONSUMER_MODE_BUTTONS)[number]["value"];

/** Knöpfe ⏻ (An, sonst „Aus“) und ☀ (Smart) mit ihren Namen, z. B. `core.control.mode.<modus>` */
export function consumerModeButtons(
  label: (mode: ConsumerModeButton | "off") => string,
): IconModeOption[] {
  return CONSUMER_MODE_BUTTONS.map((button) => ({
    ...button,
    label: label(button.value),
    ...(button.value === "on" && { offLabel: label("off") }),
  }));
}

function toneVars(color: string, background: string): string {
  return `--tone: ${toneColor(color)}; --tone-bg: ${toneColor(background)}`;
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
  /** Modus, wenn kein Knopf gedrückt ist (Standard `off`) */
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
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 5px;
      box-sizing: border-box;
      min-width: 28px;
      height: 28px;
      padding: 0;
      border: none;
      border-radius: var(--voltgate-radius-full);
      background: transparent;
      color: var(--voltgate-color-muted);
      font: inherit;
      font-size: var(--voltgate-font-size-label);
      font-weight: var(--voltgate-font-weight-bold);
      white-space: nowrap;
      cursor: pointer;
      transition:
        color 0.2s,
        background-color 0.2s;
    }
    button:hover:not(:disabled) {
      color: var(--voltgate-color-text);
    }
    /* Feste Mindestbreite: Die Pille bleibt in jedem Modus gleich breit, Schalter stehen untereinander */
    button.active {
      min-width: 74px;
      padding: 0 6px;
    }
    button.active,
    button.active:hover:not(:disabled) {
      background: var(--tone-bg);
      color: var(--tone);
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
        min-width: 36px;
        height: 36px;
      }
    }
    /* Telefon und schmale Fenster: nur die Symbole, Name und Status des Geräts brauchen den Platz */
    @media (max-width: 1099px) {
      .word {
        display: none;
      }
      button.active {
        min-width: 28px;
        padding: 0;
      }
    }
    @media (max-width: 1099px) and (pointer: coarse) {
      button.active {
        min-width: 36px;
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
      ${this.options.map((option) => this.renderButton(option))}
    </div>`;
  }

  private renderButton(option: IconModeOption) {
    const word = this.wordOf(option);
    return html`<button
      type="button"
      class=${word === undefined ? nothing : "active"}
      style=${word === undefined ? nothing : this.toneStyle(option)}
      aria-pressed=${option.value === this.value ? "true" : "false"}
      aria-label=${option.label}
      title=${option.label}
      data-value=${option.value}
      ?disabled=${this.disabled}
      @click=${() => this.press(option.value)}
    >
      <voltgate-icon name=${option.icon} size="15" stroke="2.2"></voltgate-icon>
      ${word === undefined ? nothing : html`<span class="word" aria-hidden="true">${word}</span>`}
    </button>`;
  }

  /** Wort auf dem Knopf: sein Modus, wenn er gilt, sonst bei `offValue` sein `offLabel` */
  private wordOf(option: IconModeOption): string | undefined {
    if (option.value === this.value) return option.label;
    return this.value === this.offValue ? option.offLabel : undefined;
  }

  /** Farben des breiten Knopfs: Ton des Modus, in Textfarbe ohne Ton, grau bei `offValue` */
  private toneStyle({ value, tone }: IconModeOption): string {
    if (value !== this.value) return toneVars("muted", "neutral-subtle");
    return tone ? toneVars(tone, `${tone}-subtle`) : toneVars("surface", "text");
  }

  /** Knopf des gewählten Modus schaltet aus, sonst auf seinen Modus */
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
