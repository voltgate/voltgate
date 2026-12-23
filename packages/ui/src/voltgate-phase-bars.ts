// Auslastung einer Grenze als Balken („phase_bars“ im Entwurf A): mit `currents` je Phase L1–L3 in %
// von `max` (mit `estimated` und Hinweis, wenn aus den Geräten abgeleitet), sonst ein Balken für die
// höchste Phase (`a`) mit Hinweis. Über 85 % in `danger`.
import { css, html, LitElement, nothing } from "lit";
import { defineElement } from "./define.js";
import { uiTexts } from "./texts.js";

/** Ab diesem Anteil [%] ist der Balken rot */
export const PHASE_WARN = 85;

export class VoltgatePhaseBars extends LitElement {
  static override properties = {
    currents: { attribute: false },
    max: { type: Number },
    a: { type: Number },
    label: { type: String },
    estimated: { type: Boolean },
  };
  /** Ströme L1–L3 [A], `null` ohne Phasenwerte */
  declare currents: number[] | null;
  /** Grenze [A] (bzw. in der Einheit von `a`) */
  declare max: number;
  /** Höchste Phase [A], wenn `currents` fehlt */
  declare a: number;
  /** Beschriftung des einzelnen Balkens, Standard „max. Phase“ */
  declare label: string;
  /** `currents` aus den Geräten abgeleitet, nicht gemessen */
  declare estimated: boolean;

  static override styles = css`
    :host {
      display: flex;
      flex-direction: column;
      gap: 4px;
      width: 150px;
      font-size: var(--voltgate-font-size-badge);
      color: var(--voltgate-color-muted);
    }
    .row {
      display: flex;
      align-items: center;
      gap: 6px;
    }
    .bar {
      flex: 1;
      height: 8px;
      border-radius: var(--voltgate-radius-full);
      background: var(--voltgate-color-step-track);
      overflow: hidden;
    }
    .bar i {
      display: block;
      height: 100%;
      border-radius: var(--voltgate-radius-full);
      background: var(--voltgate-color-primary);
    }
    .bar i[data-warn] {
      background: var(--voltgate-color-danger);
    }
    .pct {
      min-width: 34px;
      text-align: right;
      white-space: nowrap;
    }
  `;

  constructor() {
    super();
    this.currents = null;
    this.max = 0;
    this.a = 0;
    this.label = "";
    this.estimated = false;
  }

  override render() {
    const texts = uiTexts();
    if (this.currents && this.currents.length > 0)
      return html`${this.currents.map((value, index) => this.renderBar(`L${index + 1}`, value))}
        <span class="hint">${this.estimated ? texts.phasesDerived : nothing}</span>`;
    return html`${this.renderBar(this.label || texts.maxPhase, this.a)}
      <span class="hint">${this.label ? nothing : texts.phaseEstimated}</span>`;
  }

  private renderBar(name: string, value: number) {
    const pct = this.max > 0 ? Math.round((Math.max(value, 0) / this.max) * 100) : 0;
    return html`<div class="row" data-pct=${pct}>
      <span>${name}</span>
      <span class="bar"
        ><i style="width:${Math.min(pct, 100)}%" ?data-warn=${pct > PHASE_WARN}></i
      ></span>
      <span class="pct">${pct} %</span>
    </div>`;
  }
}

defineElement("voltgate-phase-bars", VoltgatePhaseBars);
