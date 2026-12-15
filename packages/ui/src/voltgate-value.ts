// Zahl mit Einheit, formatiert in der Sprache der Seite (`<html lang>`) oder `locale`
import { css, html, LitElement } from "lit";
import { defineElement } from "./define.js";
import { formatValue } from "./format.js";

export class VoltgateValue extends LitElement {
  static override properties = {
    value: { type: Number },
    unit: { type: String },
    decimals: { type: Number },
    locale: { type: String },
  };
  declare value: number | null;
  declare unit: string;
  declare decimals: number | undefined;
  declare locale: string;

  static override styles = css`
    :host {
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }
    .unit {
      color: var(--voltgate-color-muted);
      margin-left: 0.2em;
    }
  `;

  constructor() {
    super();
    this.value = null;
    this.unit = "";
    this.decimals = undefined;
    this.locale = "";
  }

  override render() {
    const locale = this.locale || document.documentElement.lang || "de";
    const { number, unit } = formatValue(this.value, this.unit, locale, this.decimals);
    return html`<span class="number">${number}</span
      >${unit ? html`<span class="unit">${unit}</span>` : ""}`;
  }
}

defineElement("voltgate-value", VoltgateValue);
