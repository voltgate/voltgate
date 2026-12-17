// Umschalter mit wenigen Optionen (z. B. Aus | Smart | An) als Radiogruppe; Ereignis `voltgate-change`.
// `compact`: eine Pille in der Tönung der gewählten Option; sie öffnet die Auswahl als Dialog bzw. Sheet.
import { css, html, LitElement, nothing } from "lit";
import { defineElement } from "./define.js";
import type { BadgeVariant } from "./voltgate-badge.js";
import "./voltgate-dialog.js";
import "./voltgate-icon.js";

export interface ModeOption {
  value: string;
  label: string;
  /** Tönung der Pille (`compact`), Standard `neutral` */
  tone?: BadgeVariant;
}

export class VoltgateModeSwitch extends LitElement {
  static override properties = {
    options: { attribute: false },
    value: { type: String, reflect: true },
    label: { type: String },
    disabled: { type: Boolean, reflect: true },
    size: { type: String, reflect: true },
    compact: { type: Boolean, reflect: true },
    choosing: { state: true },
  };
  declare options: ModeOption[];
  declare value: string;
  /** Name der Gruppe für Screenreader */
  declare label: string;
  declare disabled: boolean;
  /** `sm` für Zeilen in Listen */
  declare size: "md" | "sm";
  /** Pille statt Segment, für schmale Listen */
  declare compact: boolean;
  declare choosing: boolean;

  static override styles = css`
    :host {
      display: inline-flex;
    }
    [role="radiogroup"] {
      display: inline-flex;
      border: 1px solid var(--voltgate-color-border);
      border-radius: var(--voltgate-radius-control);
      overflow: hidden;
      background: var(--voltgate-color-surface);
    }
    button {
      font: inherit;
      font-size: var(--voltgate-font-size-label);
      line-height: 1.45;
      padding: 4px 11px;
      border: none;
      background: var(--voltgate-color-surface);
      color: var(--voltgate-color-muted);
      cursor: pointer;
      white-space: nowrap;
    }
    button + button {
      border-left: 1px solid var(--voltgate-color-border);
    }
    button[aria-checked="true"] {
      background: var(--voltgate-color-primary);
      color: var(--voltgate-color-on-primary);
      font-weight: var(--voltgate-font-weight-bold);
    }
    :host([size="sm"]) button {
      padding: 3px 8px;
      font-size: var(--voltgate-font-size-hint);
    }
    button:focus-visible {
      outline: 3px solid var(--voltgate-color-focus-ring);
      outline-offset: -3px;
    }
    :host([disabled]) button {
      cursor: not-allowed;
      opacity: 0.6;
    }
    .pill {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 2px 8px;
      border: none;
      border-left: none;
      border-radius: var(--voltgate-radius-full);
      background: var(--voltgate-color-neutral-subtle);
      color: var(--voltgate-color-muted);
      font-size: var(--voltgate-font-size-badge);
      font-weight: var(--voltgate-font-weight-bold);
    }
    .pill[data-tone="info"] {
      background: var(--voltgate-color-tint-primary);
      color: var(--voltgate-color-primary);
    }
    .pill[data-tone="success"] {
      background: var(--voltgate-color-success-subtle);
      color: var(--voltgate-color-success);
    }
    .pill[data-tone="warning"] {
      background: var(--voltgate-color-warning-subtle);
      color: var(--voltgate-color-warning);
    }
    .pill[data-tone="danger"] {
      background: var(--voltgate-color-danger-subtle);
      color: var(--voltgate-color-danger);
    }
    .pill[data-tone="consumer"] {
      background: var(--voltgate-color-consumer-subtle);
      color: var(--voltgate-color-consumer);
    }
    .sheet [role="radiogroup"] {
      display: flex;
      flex-direction: column;
      width: 100%;
    }
    .sheet button[role="radio"] {
      padding: 10px 12px;
      font-size: var(--voltgate-font-size-control);
      text-align: left;
    }
    .sheet button + button {
      border-left: none;
      border-top: 1px solid var(--voltgate-color-border);
    }
    @media (pointer: coarse) {
      button {
        min-height: var(--voltgate-layout-touch);
      }
    }
  `;

  constructor() {
    super();
    this.options = [];
    this.value = "";
    this.label = "";
    this.disabled = false;
    this.size = "md";
    this.compact = false;
    this.choosing = false;
  }

  override render() {
    return this.compact ? this.renderPill() : this.renderGroup();
  }

  /** Pille mit der gewählten Option; die Auswahl öffnet sich als Dialog (mobil als Sheet) */
  private renderPill() {
    const current = this.options.find((option) => option.value === this.value);
    return html`<button
        class="pill"
        data-tone=${current?.tone ?? "neutral"}
        aria-haspopup="dialog"
        aria-label=${`${this.label}: ${current?.label ?? ""}`}
        ?disabled=${this.disabled}
        @click=${() => (this.choosing = true)}
      >
        ${current?.label ?? ""}<voltgate-icon name="chev-d" size="11" stroke="2.4"></voltgate-icon>
      </button>
      ${this.choosing ? this.renderSheet() : nothing}`;
  }

  private renderSheet() {
    return html`<voltgate-dialog
      class="sheet"
      open
      width="360"
      heading=${this.label}
      @voltgate-close=${() => (this.choosing = false)}
      >${this.renderGroup()}</voltgate-dialog
    >`;
  }

  private renderGroup() {
    return html`<div role="radiogroup" aria-label=${this.label} @keydown=${this.onKey}>
      ${this.options.map((option) => {
        const checked = option.value === this.value;
        return html`<button
          role="radio"
          aria-checked=${checked}
          tabindex=${checked ? 0 : -1}
          ?disabled=${this.disabled}
          data-value=${option.value}
          @click=${() => this.choose(option.value)}
        >
          ${option.label}
        </button>`;
      })}
    </div>`;
  }

  /** Klick wählt und schließt die Auswahl (`compact`); Pfeiltasten wählen nur */
  private choose(value: string): void {
    this.choosing = false;
    this.select(value);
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
