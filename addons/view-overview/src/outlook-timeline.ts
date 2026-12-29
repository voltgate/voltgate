// Zeitleiste einer Strategie im Popup „Verhalten im Modus Smart“: 24 h ab jetzt als schmales Band,
// darauf die geplanten Zeiten nach Art (an, Mindestleistung, Netzladen, Halten, aus), links die Linie
// „jetzt“ und darunter eine Achse mit vier Marken. Die Breite folgt dem Popup (feste Einheiten in der
// `viewBox` wie bei „Heute“); den Inhalt nennt `label` für Screenreader.
import type { OutlookSlot } from "@voltgate/sdk/schema";
import { css, html, LitElement, svg } from "lit";
import { axisMarks, slotClass } from "./outlook-model.js";

/** Breite in Einheiten der viewBox */
const UNITS = 1000;
const HEIGHT = 14;

export class OutlookTimeline extends LitElement {
  static override properties = {
    from: { type: Number },
    to: { type: Number },
    slots: { attribute: false },
    timezone: { type: String },
    label: { type: String },
    nowLabel: { type: String, attribute: "now-label" },
  };
  declare from: number;
  declare to: number;
  declare slots: readonly OutlookSlot[];
  /** Zeitzone der Anlage für die Achse */
  declare timezone: string;
  /** Zugänglicher Name, z. B. „Strompreis: an 23:15–00:00“ */
  declare label: string;
  /** Erste Marke der Achse („jetzt“) */
  declare nowLabel: string;

  static override styles = css`
    :host {
      display: block;
    }
    svg {
      display: block;
      border-radius: var(--voltgate-radius-control);
      background: var(--voltgate-color-note-bg);
    }
    .force-on {
      fill: var(--voltgate-color-primary);
    }
    .min-power {
      fill: color-mix(in srgb, var(--voltgate-color-primary) 45%, transparent);
    }
    .charge {
      fill: var(--voltgate-color-battery);
    }
    .hold {
      fill: url(#hold);
    }
    .hatch {
      stroke: var(--voltgate-color-battery);
      stroke-width: 2;
    }
    .force-off,
    .normal {
      fill: var(--voltgate-color-control-off);
    }
    .now {
      stroke: var(--voltgate-color-text);
      stroke-width: 2;
    }
    .axis {
      position: relative;
      height: 1.2em;
      margin-top: var(--voltgate-space-0-5);
      color: var(--voltgate-color-muted);
      font-size: var(--voltgate-font-size-hint);
      font-variant-numeric: tabular-nums;
    }
    .axis span {
      position: absolute;
      transform: translateX(-50%);
      white-space: nowrap;
    }
    .axis span:first-child {
      transform: none;
    }
  `;

  constructor() {
    super();
    this.from = 0;
    this.to = 0;
    this.slots = [];
    this.timezone = "UTC";
    this.label = "";
    this.nowLabel = "";
  }

  override render() {
    return html`${this.renderBand()} ${this.renderAxis()}`;
  }

  /** Band mit den Balken und der Linie „jetzt“ */
  private renderBand() {
    return html`<svg
      role="img"
      aria-label=${this.label}
      width="100%"
      height=${HEIGHT}
      viewBox="0 0 ${UNITS} ${HEIGHT}"
      preserveAspectRatio="none"
    >
      <defs>
        <pattern id="hold" width="8" height="8" patternUnits="userSpaceOnUse">
          <line class="hatch" x1="0" y1="8" x2="8" y2="0"></line>
        </pattern>
      </defs>
      ${this.slots.map((slot) => this.renderSlot(slot))}
      <line class="now" x1="1" x2="1" y1="0" y2=${HEIGHT} vector-effect="non-scaling-stroke"></line>
    </svg>`;
  }

  /** Balken eines Slots, auf den Zeitraum geschnitten */
  private renderSlot(slot: OutlookSlot) {
    const x = this.xOf(Math.max(slot.start, this.from));
    const width = Math.round((this.xOf(Math.min(slot.end, this.to)) - x) * 10) / 10;
    if (width <= 0) return null;
    return svg`<rect class=${slotClass(slot)} data-slot x=${x} y="0" width=${width}
      height=${HEIGHT}></rect>`;
  }

  /** „jetzt“ und drei Uhrzeiten im Abstand von 6 h (volle Stunden der Anlage) */
  private renderAxis() {
    const marks = axisMarks(this.from, this.to, this.timezone);
    return html`<div class="axis" aria-hidden="true">
      <span style="left: 0">${this.nowLabel}</span>
      ${marks.map(
        (mark) =>
          html`<span style="left: ${(this.xOf(mark.ts) / UNITS) * 100}%">${mark.label}</span>`,
      )}
    </div>`;
  }

  private xOf(ts: number): number {
    const span = this.to - this.from;
    return span > 0 ? Math.round(((ts - this.from) / span) * UNITS * 10) / 10 : 0;
  }
}

if (!customElements.get("view-overview-outlook-timeline"))
  customElements.define("view-overview-outlook-timeline", OutlookTimeline);
