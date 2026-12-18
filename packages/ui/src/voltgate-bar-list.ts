// Waagrechte Balken mit Name und Wert („room_bars“ im Entwurf A), z. B. Verbrauch nach Raum: die
// Länge relativ zum größten Wert, Werte rechtsbündig mit gleich breiten Ziffern
import { css, html, LitElement } from "lit";
import { defineElement } from "./define.js";
import { formatValue } from "./format.js";
import { toneColor } from "./tone.js";

export interface BarItem {
  label: string;
  value: number;
  unit: string;
}

export class VoltgateBarList extends LitElement {
  static override properties = {
    items: { attribute: false },
    color: { type: String },
    locale: { type: String },
    decimals: { type: Number },
    label: { type: String },
  };
  declare items: BarItem[];
  /** Farb-Token der Balken, Standard `consumer` */
  declare color: string;
  declare locale: string;
  /** Nachkommastellen der Werte (ohne Angabe wie `formatValue`) */
  declare decimals: number | undefined;
  /** Name der Liste für Screenreader */
  declare label: string;

  static override styles = css`
    ul {
      display: flex;
      flex-direction: column;
      gap: 7px;
      margin: 0;
      padding: 0;
      list-style: none;
      font-size: var(--voltgate-font-size-label);
    }
    li {
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .name {
      flex: none;
      width: 96px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .bar {
      flex: 1;
      height: 10px;
      border-radius: var(--voltgate-radius-full);
      background: var(--voltgate-color-step-track);
      overflow: hidden;
    }
    .bar i {
      display: block;
      height: 100%;
      border-radius: var(--voltgate-radius-full);
    }
    .value {
      flex: none;
      min-width: 62px;
      text-align: right;
      font-weight: var(--voltgate-font-weight-bold);
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }
  `;

  constructor() {
    super();
    this.items = [];
    this.color = "consumer";
    this.locale = "de";
    this.decimals = undefined;
    this.label = "";
  }

  override render() {
    const max = Math.max(0, ...this.items.map((item) => item.value));
    return html`<ul aria-label=${this.label}>
      ${this.items.map((item) => this.renderItem(item, max))}
    </ul>`;
  }

  private renderItem(item: BarItem, max: number) {
    const pct = max > 0 ? Math.round((Math.max(item.value, 0) / max) * 100) : 0;
    const value = formatValue(item.value, item.unit, this.locale, this.decimals);
    const text = `${value.number} ${value.unit}`;
    return html`<li aria-label="${item.label}: ${text}">
      <span class="name" title=${item.label}>${item.label}</span>
      <span class="bar" aria-hidden="true"
        ><i style="width: ${pct}%; background: ${toneColor(this.color)}"></i
      ></span>
      <span class="value">${text}</span>
    </li>`;
  }
}

defineElement("voltgate-bar-list", VoltgateBarList);
