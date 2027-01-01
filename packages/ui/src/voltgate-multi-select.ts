// Mehrfachauswahl im Formular (`nodeRef` mit `multiple`): Name links, rechts „+9 weitere“ mit den nicht
// gewählten Einträgen (`voltgate-more-menu`), darunter die gewählten als Pills in der Reihenfolge der
// Optionen. Ein Klick auf eine Pill entfernt sie. Meldet `voltgate-change` mit `{value}` (alle Werte).
// Baustein von `voltgate-form`, Texte aus `core.form.*`.
import { css, html, LitElement, nothing } from "lit";
import { defineElement } from "./define.js";
import type { Translate } from "./form-controls.js";
import { chipButtonStyles } from "./form-styles.js";
import "./voltgate-more-menu.js";
import type { VoltgateMoreMenu } from "./voltgate-more-menu.js";

interface SelectOption {
  value: string;
  label: string;
}

export class VoltgateMultiSelect extends LitElement {
  static override properties = {
    options: { attribute: false },
    value: { attribute: false },
    label: { type: String },
    required: { type: Boolean },
    disabled: { type: Boolean },
    t: { attribute: false },
  };
  static override styles = [
    chipButtonStyles,
    css`
      /* Bezug für das Menü: Es öffnet unter den Pills */
      :host {
        position: relative;
        display: grid;
        gap: var(--voltgate-space-1);
      }
      .head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--voltgate-space-2);
      }
      .label {
        font-size: var(--voltgate-font-size-label);
        font-weight: var(--voltgate-font-weight-bold);
      }
      button.chip:focus-visible {
        outline: 3px solid var(--voltgate-color-focus-ring);
        outline-offset: 1px;
      }
      .empty {
        color: var(--voltgate-color-muted);
        font-size: var(--voltgate-font-size-sm);
      }
    `,
  ];
  declare options: SelectOption[];
  /** Gewählte Werte; Werte ohne Option bleiben erhalten, sind aber nicht zu sehen */
  declare value: string[];
  declare label: string;
  declare required: boolean;
  declare disabled: boolean;
  declare t: Translate;

  constructor() {
    super();
    this.options = [];
    this.value = [];
    this.label = "";
    this.required = false;
    this.disabled = false;
    this.t = (key) => key;
  }

  override render() {
    const selected = this.options.filter((option) => this.value.includes(option.value));
    return html`<div class="head">
        <span class="label" id="label"
          >${this.label}${this.required ? html`<span aria-hidden="true"> *</span>` : nothing}</span
        >
        ${this.disabled ? nothing : this.renderMenu()}
      </div>
      <div class="chips" role="group" aria-labelledby="label">
        ${
          selected.length === 0
            ? html`<span class="empty">${this.t("core.form.none")}</span>`
            : selected.map((option) => this.renderChip(option))
        }
      </div>`;
  }

  private renderMenu() {
    const rest = this.options.filter((option) => !this.value.includes(option.value));
    const key = rest.length === 1 ? "core.form.moreOne" : "core.form.more";
    return html`<voltgate-more-menu
      .entries=${rest}
      label=${this.t(key, { count: rest.length })}
      heading=${this.t("core.form.select")}
      @voltgate-change=${this.onAdd}
    ></voltgate-more-menu>`;
  }

  private renderChip({ value, label }: SelectOption) {
    return html`<button
      type="button"
      class="chip"
      data-value=${value}
      aria-pressed="true"
      title=${this.disabled ? nothing : this.t("core.form.remove")}
      ?disabled=${this.disabled}
      @click=${() => void this.deselect(value)}
    >
      ${label}
    </button>`;
  }

  private readonly onAdd = (event: CustomEvent<{ value: string }>) =>
    this.change([...this.value, event.detail.value]);

  /** Mit der letzten Pill verschwindet auch der Fokus: weiter beim Menü */
  private async deselect(value: string): Promise<void> {
    this.change(this.value.filter((each) => each !== value));
    await this.updateComplete;
    if (this.shadowRoot?.activeElement) return;
    this.renderRoot.querySelector<VoltgateMoreMenu>("voltgate-more-menu")?.focus();
  }

  private change(value: string[]): void {
    this.value = value;
    this.dispatchEvent(new CustomEvent("voltgate-change", { detail: { value } }));
  }
}

defineElement("voltgate-multi-select", VoltgateMultiSelect);
