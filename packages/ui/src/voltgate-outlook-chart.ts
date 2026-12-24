// Vorschau über 24 h in Viertelstunden (Gerätedetail): 96 Balken, Höhe nach Preis (ohne Tarif alle
// gleich hoch), Farbe nach führender Strategie (`--voltgate-color-strategy-N`, mit `muted` grau),
// darunter das PV-Band und gestrichelt der gespeicherte Stand; senkrechte Linie an der Deadline.
// Achse alle 3 h, schmal alle 6 h (Container-Query). Tooltip per Zeiger und Pfeiltasten.
import { css, html, LitElement, nothing, svg } from "lit";
import { defineElement } from "./define.js";
import { uiTexts } from "./texts.js";

/** Eine Viertelstunde der Vorschau */
export interface OutlookBar {
  /** Beginn [ms] */
  start: number;
  /** Uhrzeit des Beginns in Ortszeit, z. B. „03:15“ */
  time: string;
  /** Führende Strategie als Index in `labels`; `null` = keine */
  owner: number | null;
  /** Preis [ct/kWh]; `null` ohne Tarif */
  price: number | null;
  /** PV-Prognose [W]; `null` ohne Prognose */
  pv: number | null;
  /** Im gespeicherten Stand läuft hier eine Strategie */
  saved: boolean;
}

const QUARTER_MS = 900_000;
const SLOT = 10;
const BAR_TOP = 4;
const BAR_H = 72;
const MIN_H = 8;
const PV_TOP = 80;
const PV_H = 14;
const SAVED_Y = 99;
const HEIGHT = 102;

export class VoltgateOutlookChart extends LitElement {
  static override properties = {
    bars: { attribute: false },
    labels: { attribute: false },
    deadline: { attribute: false },
    muted: { type: Boolean, reflect: true },
    locale: { type: String },
    active: { state: true },
  };
  declare bars: OutlookBar[];
  /** Namen der Strategien in der Reihenfolge der Farben */
  declare labels: string[];
  /** Deadline [ms]; `null` ohne */
  declare deadline: number | null;
  /** Grau, z. B. ohne „Schalten erlauben“ */
  declare muted: boolean;
  declare locale: string;
  /** Balken mit Tooltip */
  declare active: number | null;

  static override styles = css`
    :host {
      display: block;
      position: relative;
      container-type: inline-size;
      color: var(--voltgate-color-muted);
      font-size: var(--voltgate-font-size-badge);
    }
    svg {
      display: block;
      width: 100%;
      height: 120px;
      outline: none;
    }
    svg:focus-visible {
      outline: 3px solid var(--voltgate-color-focus-ring);
      border-radius: var(--voltgate-radius-control);
    }
    .free {
      fill: var(--voltgate-color-neutral-strong);
    }
    :host([muted]) .owned {
      fill: var(--voltgate-color-muted);
    }
    .on {
      stroke: var(--voltgate-color-text);
      stroke-width: 1.5;
      vector-effect: non-scaling-stroke;
    }
    .pv {
      fill: var(--voltgate-color-pv);
      opacity: 0.35;
    }
    .saved {
      stroke: var(--voltgate-color-text);
      stroke-width: 2;
      stroke-dasharray: 4 3;
      vector-effect: non-scaling-stroke;
    }
    .deadline {
      stroke: var(--voltgate-color-danger);
      stroke-width: 1.5;
      vector-effect: non-scaling-stroke;
    }
    .axis {
      position: relative;
      height: 1.4em;
    }
    .tick {
      position: absolute;
      transform: translateX(-50%);
      white-space: nowrap;
    }
    @container (max-width: 480px) {
      .tick:not(.major) {
        display: none;
      }
    }
    .tip {
      position: absolute;
      top: -8px;
      transform: translate(-50%, -100%);
      padding: 4px 8px;
      border-radius: var(--voltgate-radius-control);
      background: var(--voltgate-color-surface);
      color: var(--voltgate-color-text);
      border: 1px solid var(--voltgate-color-border);
      white-space: nowrap;
      pointer-events: none;
    }
  `;

  constructor() {
    super();
    this.bars = [];
    this.labels = [];
    this.deadline = null;
    this.muted = false;
    this.locale = "de";
    this.active = null;
  }

  override render() {
    const width = Math.max(this.bars.length, 1) * SLOT;
    return html`<svg
        viewBox="0 0 ${width} ${HEIGHT}"
        preserveAspectRatio="none"
        tabindex="0"
        role="img"
        aria-label=${uiTexts().outlookChart}
        aria-describedby="tip"
        @pointermove=${this.onPointer}
        @pointerleave=${this.clear}
        @keydown=${this.onKey}
        @focus=${this.onFocus}
        @blur=${this.clear}
      >
        ${this.renderBars()} ${this.renderPv()} ${this.renderSaved()} ${this.renderDeadline()}
      </svg>
      ${this.renderAxis()} ${this.renderTip()}`;
  }

  private renderBars() {
    const height = this.heightOf();
    return this.bars.map((bar, index) => {
      const h = height(bar.price);
      const classes = [bar.owner === null ? "free" : "owned", index === this.active ? "on" : ""];
      return svg`<rect
        class=${classes.join(" ")}
        x=${index * SLOT + 1}
        y=${BAR_TOP + BAR_H - h}
        width=${SLOT - 2}
        height=${h}
        style=${this.fillOf(bar)}
      ></rect>`;
    });
  }

  /** Höhe je Preis: min…max der 24 h auf `MIN_H`…`BAR_H`; ohne Tarif alle gleich */
  private heightOf(): (price: number | null) => number {
    const prices = this.bars.flatMap((bar) => (bar.price === null ? [] : [bar.price]));
    if (prices.length === 0) return () => BAR_H * 0.6;
    const [min, max] = [Math.min(...prices), Math.max(...prices)];
    const span = max - min;
    return (price) => {
      if (price === null || span === 0) return price === null ? MIN_H : BAR_H * 0.6;
      return MIN_H + ((price - min) / span) * (BAR_H - MIN_H);
    };
  }

  /** Farbe der Strategie; ohne Führung bzw. mit `muted` über die Klassen */
  private fillOf(bar: OutlookBar): string {
    if (bar.owner === null || this.muted) return "";
    return `fill: var(--voltgate-color-strategy-${(bar.owner % 4) + 1})`;
  }

  /** PV-Band als Fläche, skaliert auf den höchsten Wert */
  private renderPv() {
    const max = Math.max(0, ...this.bars.map((bar) => bar.pv ?? 0));
    if (max <= 0) return nothing;
    const y = (bar: OutlookBar) => PV_TOP + PV_H - ((bar.pv ?? 0) / max) * PV_H;
    const top = this.bars.map((bar, i) => `${i * SLOT},${y(bar)} ${(i + 1) * SLOT},${y(bar)}`);
    const width = this.bars.length * SLOT;
    const points = `0,${PV_TOP + PV_H} ${top.join(" ")} ${width},${PV_TOP + PV_H}`;
    return svg`<polygon class="pv" data-testid="pv" points=${points}></polygon>`;
  }

  /** Gespeicherter Stand: gestrichelte Linie je zusammenhängendem Abschnitt */
  private renderSaved() {
    return runs(this.bars.map((bar) => bar.saved)).map(
      ([from, to]) =>
        svg`<line class="saved" x1=${from * SLOT} x2=${to * SLOT} y1=${SAVED_Y} y2=${SAVED_Y}></line>`,
    );
  }

  private renderDeadline() {
    const first = this.bars[0];
    if (this.deadline === null || !first) return nothing;
    const x = ((this.deadline - first.start) / QUARTER_MS) * SLOT;
    if (x < 0 || x > this.bars.length * SLOT) return nothing;
    return svg`<line class="deadline" data-testid="deadline" x1=${x} x2=${x} y1="0" y2=${HEIGHT}></line>`;
  }

  /** Volle Stunden durch 3 teilbar; durch 6 teilbar bleiben auch schmal (`major`) */
  private renderAxis() {
    const count = Math.max(this.bars.length, 1);
    const ticks = this.bars.flatMap((bar, index) => {
      const [hour = "", minute = ""] = bar.time.split(":");
      if (minute !== "00" || Number(hour) % 3 !== 0) return [];
      const left = `left: ${(index / count) * 100}%`;
      const major = Number(hour) % 6 === 0 ? "tick major" : "tick";
      return [html`<span class=${major} style=${left}>${hour}</span>`];
    });
    return html`<div class="axis" aria-hidden="true">${ticks}</div>`;
  }

  private renderTip() {
    const bar = this.active === null ? undefined : this.bars[this.active];
    if (!bar || this.active === null) return html`<div id="tip" hidden></div>`;
    const left = `left: ${((this.active + 0.5) / this.bars.length) * 100}%`;
    return html`<div id="tip" class="tip" role="tooltip" style=${left}>${this.tipText(bar)}</div>`;
  }

  /** „03:15 · 18,4 ct/kWh · Ladeplan“ */
  private tipText(bar: OutlookBar): string {
    const texts = uiTexts();
    const number = new Intl.NumberFormat(this.locale, { maximumFractionDigits: 1 });
    const price =
      bar.price === null ? texts.outlookNoPrice : `${number.format(bar.price)} ${texts.priceUnit}`;
    const owner = bar.owner === null ? texts.outlookNone : (this.labels[bar.owner] ?? "");
    return [bar.time, price, owner].join(" · ");
  }

  private readonly onPointer = (event: PointerEvent) => {
    const rect = (event.currentTarget as SVGElement).getBoundingClientRect();
    if (rect.width <= 0) return;
    const index = Math.floor(((event.clientX - rect.left) / rect.width) * this.bars.length);
    this.active = clamp(index, this.bars.length);
  };

  private readonly onKey = (event: KeyboardEvent) => {
    const steps: Record<string, number> = { ArrowRight: 1, ArrowLeft: -1, End: 1e3, Home: -1e3 };
    if (event.key === "Escape") return this.clear();
    const step = steps[event.key];
    if (step === undefined) return;
    event.preventDefault();
    this.active = clamp((this.active ?? 0) + step, this.bars.length);
  };

  /** Mit der Tastatur beim ersten Balken mit Strategie beginnen */
  private readonly onFocus = () => {
    const owned = this.bars.findIndex((bar) => bar.owner !== null);
    this.active = this.bars.length === 0 ? null : Math.max(owned, 0);
  };

  private readonly clear = () => {
    this.active = null;
  };
}

/** Index innerhalb von 0 … count − 1; ohne Balken `null` */
function clamp(index: number, count: number): number | null {
  return count === 0 ? null : Math.min(Math.max(index, 0), count - 1);
}

/** Zusammenhängende Abschnitte `[von, bis)` mit `true` */
export function runs(flags: readonly boolean[]): [number, number][] {
  const result: [number, number][] = [];
  flags.forEach((flag, index) => {
    const last = result.at(-1);
    if (!flag) return;
    if (last && last[1] === index) last[1] = index + 1;
    else result.push([index, index + 1]);
  });
  return result;
}

defineElement("voltgate-outlook-chart", VoltgateOutlookChart);
