// Werte zu einem Punkt oder Zeitraum eines Diagramms: Titel und Zeilen mit Markierung in der Farbe der
// Reihe. Die Karte schwebt rechts neben dem Zeiger und wechselt nach links, wenn rechts kein Platz ist.
// Die Lage der Zeichenfläche setzt das Elternelement über `left` und `top` (`style`). Unter 760 px
// Fensterbreite stehen die Werte stattdessen fest im Fluss über der Zeichenfläche.
import { css, html, LitElement, nothing } from "lit";
import { styleMap } from "lit/directives/style-map.js";
import { defineElement } from "./define.js";
import { toneColor } from "./tone.js";

export interface ReadoutRow {
  label: string;
  value: string;
  /** Farb-Token und Form der Markierung; ohne beides eine Nebenzeile */
  color?: string;
  mark?: "line" | "dash" | "box";
}

export interface Readout {
  title: string;
  rows: ReadoutRow[];
  /** Statt Zeilen, z. B. „Kein Gerät in Betrieb“ */
  note?: string;
}

/** Breite der schwebenden Karte und Abstand zum Zeiger in px */
export const READOUT_WIDTH = 214;
const GAP = 12;

/** Titel und Werte als ein Satz, z. B. für `aria-valuetext` */
export function readoutText(readout: Readout | null): string {
  if (!readout) return "";
  const rows = readout.rows.map((row) => `${row.label} ${row.value}`);
  return [readout.title, ...(readout.note ? [readout.note] : rows)].join(", ");
}

/** Linker Rand der Karte: rechts vom Zeiger, sonst links davon, sonst so weit rechts wie möglich */
export function readoutLeft(x: number, start: number, width: number): number {
  const right = x + GAP;
  if (right + READOUT_WIDTH <= width) return right;
  const left = start - GAP - READOUT_WIDTH;
  return left >= 0 ? left : Math.max(0, width - READOUT_WIDTH);
}

export class VoltgateReadout extends LitElement {
  static override properties = {
    readout: { attribute: false },
    x: { type: Number },
    start: { type: Number },
    width: { type: Number },
    hint: { type: String },
    reserve: { type: Number },
  };
  declare readout: Readout | null;
  /** Lage des Zeigers bzw. rechter Rand des Zeitraums in px */
  declare x: number;
  /** Linker Rand des Zeitraums in px; ohne Angabe wie `x` */
  declare start: number | undefined;
  /** Breite der Zeichenfläche in px */
  declare width: number;
  /** Feste Zeile auf schmalen Fenstern: Text ohne Auswahl, z. B. zur Bedienung */
  declare hint: string;
  /** Feste Zeile: Platz für so viele Zeilen, damit sich die Höhe beim Berühren nicht ändert */
  declare reserve: number;

  static override styles = css`
    :host {
      position: absolute;
      z-index: 1;
      pointer-events: none;
      font-size: var(--voltgate-font-size-hint);
      line-height: 1.5;
    }
    .card {
      position: absolute;
      top: 0;
      box-sizing: border-box;
      width: ${READOUT_WIDTH}px;
      padding: 8px 10px;
      border: 1px solid var(--voltgate-color-border);
      border-radius: var(--voltgate-radius-control);
      background: var(--voltgate-color-surface);
      box-shadow: 0 4px 14px var(--voltgate-color-neutral-strong);
    }
    .title {
      margin-bottom: 4px;
      color: var(--voltgate-color-text);
      font-weight: var(--voltgate-font-weight-bold);
      font-variant-numeric: tabular-nums;
    }
    .row {
      display: flex;
      align-items: center;
      gap: 6px;
    }
    .label {
      flex: 1;
      min-width: 0;
      overflow: hidden;
      color: var(--voltgate-color-muted);
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .value {
      color: var(--voltgate-color-text);
      font-weight: var(--voltgate-font-weight-bold);
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }
    .note,
    .hint {
      color: var(--voltgate-color-muted);
    }
    .mark {
      flex: none;
      width: 12px;
      border-top: 2px solid var(--mark);
    }
    .mark.dash {
      height: 2px;
      border: 0;
      background: linear-gradient(to right, var(--mark) 5px, transparent 5px 7px, var(--mark) 7px);
    }
    .mark.box {
      height: 10px;
      width: 10px;
      margin: 0 1px;
      border: 0;
      border-radius: 2px;
      background: var(--mark);
    }
    @media (min-width: 760px) {
      .hint {
        display: none;
      }
    }
    @media (max-width: 759px) {
      :host {
        position: static;
        display: block;
      }
      /* Titel und je zwei Werte in einer Zeile */
      .frame {
        min-height: calc(1.5em * (1 + var(--lines)) + 4px);
        padding-bottom: 8px;
      }
      .card {
        position: static;
        width: auto;
        padding: 0;
        border: 0;
        box-shadow: none;
      }
      .rows {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        column-gap: 16px;
      }
    }
  `;

  constructor() {
    super();
    this.readout = null;
    this.x = 0;
    this.start = undefined;
    this.width = 0;
    this.hint = "";
    this.reserve = 0;
  }

  override render() {
    if (!this.readout && !this.hint && !this.reserve) return nothing;
    const lines = String(Math.ceil(this.reserve / 2));
    return html`<div class="frame" style=${styleMap({ "--lines": lines })}>
      ${this.readout ? this.renderCard(this.readout) : html`<div class="hint">${this.hint}</div>`}
    </div>`;
  }

  private renderCard(readout: Readout) {
    const left = readoutLeft(this.x, this.start ?? this.x, this.width);
    return html`<div class="card" style=${styleMap({ left: `${left}px` })}>
      <div class="title">${readout.title}</div>
      ${
        readout.note
          ? html`<div class="note">${readout.note}</div>`
          : html`<div class="rows">${readout.rows.map((row) => this.renderRow(row))}</div>`
      }
    </div>`;
  }

  private renderRow(row: ReadoutRow) {
    const mark = row.mark
      ? html`<span
          class="mark ${row.mark}"
          style=${styleMap({ "--mark": toneColor(row.color ?? "primary") })}
        ></span>`
      : nothing;
    return html`<div class="row">
      ${mark}<span class="label">${row.label}</span><span class="value">${row.value}</span>
    </div>`;
  }
}

defineElement("voltgate-readout", VoltgateReadout);
