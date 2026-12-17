// Kennzahl („.a-kpi“): Icon in einer getönten Fläche, Label, Wert und Zusatz. `variant="strip"` ist die
// schmale Zelle der mobilen Kennzahlen-Leiste (Icon, Wert, Label untereinander).
import { css, html, LitElement, nothing } from "lit";
import { defineElement } from "./define.js";
import { toneColor } from "./tone.js";
import "./voltgate-icon.js";

export type KpiVariant = "card" | "strip";

export class VoltgateKpi extends LitElement {
  static override properties = {
    icon: { type: String },
    tone: { type: String },
    label: { type: String },
    value: { type: String },
    note: { type: String },
    variant: { type: String, reflect: true },
  };
  /** Name eines Icons aus `voltgate-icon` */
  declare icon: string;
  /** Farb-Token der Funktion, z. B. `pv`, `home`, `battery`, `grid` */
  declare tone: string;
  declare label: string;
  declare value: string;
  /** Zusatz unter dem Wert, z. B. „Prognose heute 41 kWh“ */
  declare note: string;
  declare variant: KpiVariant;

  static override styles = css`
    :host {
      display: block;
      min-width: 0;
    }
    .kpi {
      display: flex;
      align-items: center;
      gap: 12px;
    }
    .icon {
      display: flex;
      flex: none;
      align-items: center;
      justify-content: center;
      width: 32px;
      height: 32px;
      border-radius: var(--voltgate-radius-control);
      background: color-mix(in srgb, var(--tone) 10%, transparent);
      color: var(--tone);
    }
    .text {
      display: flex;
      flex-direction: column;
      min-width: 0;
    }
    .label {
      color: var(--voltgate-color-muted);
      font-size: var(--voltgate-font-size-label);
      font-weight: var(--voltgate-font-weight-bold);
    }
    .value {
      font-size: var(--voltgate-font-size-title);
      font-weight: var(--voltgate-font-weight-heavy);
      font-variant-numeric: tabular-nums;
      letter-spacing: -0.5px;
      line-height: 1.1;
    }
    .note {
      color: var(--voltgate-color-muted);
      font-size: var(--voltgate-font-size-hint);
    }
    :host([variant="strip"]) .kpi {
      flex-direction: column;
      gap: 2px;
      text-align: center;
    }
    :host([variant="strip"]) .icon {
      width: auto;
      height: auto;
      background: none;
    }
    :host([variant="strip"]) .value {
      font-size: var(--voltgate-font-size-card-title);
      font-weight: var(--voltgate-font-weight-bold);
      letter-spacing: 0;
    }
    :host([variant="strip"]) .label {
      font-size: var(--voltgate-font-size-caption);
      font-weight: var(--voltgate-font-weight-normal);
    }
    @media (max-width: 899px) {
      :host(:not([variant="strip"])) .value {
        font-size: var(--voltgate-font-size-lg);
      }
    }
  `;

  constructor() {
    super();
    this.icon = "";
    this.tone = "primary";
    this.label = "";
    this.value = "";
    this.note = "";
    this.variant = "card";
  }

  override render() {
    const icon = html`<span class="icon" style="--tone: ${toneColor(this.tone)}"
      ><voltgate-icon name=${this.icon} size="18"></voltgate-icon
    ></span>`;
    if (this.variant === "strip") {
      return html`<div class="kpi">
        ${icon}<span class="value">${this.value}</span><span class="label">${this.label}</span>
      </div>`;
    }
    return html`<div class="kpi">
      ${icon}
      <div class="text">
        <span class="label">${this.label}</span><span class="value">${this.value}</span>
        ${this.note ? html`<span class="note">${this.note}</span>` : nothing}
      </div>
    </div>`;
  }
}

defineElement("voltgate-kpi", VoltgateKpi);
