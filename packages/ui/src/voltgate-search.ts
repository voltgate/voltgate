// Suchfeld mit Lupe nach `.a-in`: `value`, `placeholder`, `label` (Name für Screenreader); das
// Ereignis `input` des Felds kommt durch die Shadow-Grenze (`composed`), `value` folgt der Eingabe
import { css, html, LitElement } from "lit";
import { live } from "lit/directives/live.js";
import { defineElement } from "./define.js";
import "./voltgate-icon.js";

export class VoltgateSearch extends LitElement {
  static override properties = {
    value: { type: String },
    placeholder: { type: String },
    label: { type: String },
  };
  declare value: string;
  declare placeholder: string;
  declare label: string;

  static override styles = css`
    :host {
      display: block;
    }
    label {
      display: flex;
      align-items: center;
      gap: 8px;
      min-height: 36px;
      padding: 0 10px;
      border: 1px solid var(--voltgate-color-border);
      border-radius: var(--voltgate-radius-control);
      background: var(--voltgate-color-surface);
      color: var(--voltgate-color-muted);
      cursor: text;
    }
    label:focus-within {
      border-color: var(--voltgate-color-primary);
      outline: 3px solid var(--voltgate-color-focus-ring);
    }
    input {
      flex: 1;
      min-width: 0;
      padding: 8px 0;
      border: 0;
      outline: none;
      background: none;
      color: var(--voltgate-color-text);
      font: inherit;
      font-size: var(--voltgate-font-size-sm);
    }
    input::placeholder {
      color: var(--voltgate-color-placeholder);
    }
  `;

  constructor() {
    super();
    this.value = "";
    this.placeholder = "";
    this.label = "";
  }

  override render() {
    return html`<label>
      <voltgate-icon name="search" size="16"></voltgate-icon>
      <input
        type="search"
        aria-label=${this.label || this.placeholder}
        placeholder=${this.placeholder}
        .value=${live(this.value)}
        @input=${this.onInput}
      />
    </label>`;
  }

  private onInput(event: Event): void {
    this.value = (event.target as HTMLInputElement).value;
  }
}

defineElement("voltgate-search", VoltgateSearch);
