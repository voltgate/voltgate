// Ausgeblendete Reihen des Tagesdiagramms: Knopf „+9 weitere“ hinter den Pills, darunter ein Menü mit
// den Reihen und ihrer Energie des Tages. Ein Klick blendet eine Reihe ein (Ereignis `series-show`), das
// Menü bleibt für weitere offen; Esc und ein Klick daneben schließen es. Es liegt am nächsten
// positionierten Vorfahren (`position: relative`), damit es auch schmal in die Karte passt.
import type { ViewContext } from "@voltgate/sdk/view";
import { formatValue, toneColor } from "@voltgate/ui";
import { css, html, LitElement, nothing, type PropertyValues } from "lit";
import { styleMap } from "lit/directives/style-map.js";
import type { HiddenSeries } from "./model.js";

/** Detail von `series-show`: Id der Reihe, die der Nutzer einblendet */
export interface SeriesShowDetail {
  id: string;
}

export class HistorySeriesMenu extends LitElement {
  static override properties = {
    ctx: { attribute: false },
    entries: { attribute: false },
    open: { state: true },
  };
  static override styles = css`
    :host {
      display: contents;
    }
    button {
      border: 0;
      background: none;
      color: var(--voltgate-color-text);
      font: inherit;
      font-size: var(--voltgate-font-size-meta);
      line-height: 1.45;
      white-space: nowrap;
      cursor: pointer;
    }
    button:focus-visible {
      outline: 3px solid var(--voltgate-color-focus-ring);
      outline-offset: 1px;
    }
    .more {
      display: inline-flex;
      align-items: center;
      gap: var(--voltgate-space-1-5);
      padding: var(--voltgate-space-1) var(--voltgate-space-3);
      border: 1px dashed var(--voltgate-color-checkbox-border);
      border-radius: var(--voltgate-radius-full);
    }
    .menu {
      position: absolute;
      z-index: 2;
      top: calc(100% + var(--voltgate-space-1-5));
      right: 0;
      box-sizing: border-box;
      width: min(400px, 100%);
      padding: var(--voltgate-space-2-5);
      border: 1px solid var(--voltgate-color-border);
      border-radius: var(--voltgate-radius-md);
      background: var(--voltgate-color-surface);
      box-shadow: 0 4px 14px var(--voltgate-color-neutral-strong);
    }
    .title {
      padding: 0 var(--voltgate-space-2) var(--voltgate-space-1-5);
      color: var(--voltgate-color-muted);
      font-size: var(--voltgate-font-size-hint);
    }
    /* Absteigend sortiert: erst die linke Spalte von oben nach unten, dann die rechte */
    .entries {
      display: grid;
      grid-auto-flow: column;
      grid-template-rows: repeat(var(--rows), auto);
      grid-template-columns: repeat(2, minmax(0, 1fr));
      column-gap: var(--voltgate-space-1-5);
    }
    .entry {
      display: flex;
      align-items: center;
      gap: var(--voltgate-space-2);
      min-height: 32px;
      padding: 0 var(--voltgate-space-2);
      border-radius: var(--voltgate-radius-sm);
      text-align: left;
    }
    .entry:hover {
      background: var(--voltgate-color-neutral-subtle);
    }
    .dot {
      flex: none;
      width: 9px;
      height: 9px;
      border-radius: 50%;
    }
    .label {
      flex: 1;
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .energy {
      color: var(--voltgate-color-muted);
      font-variant-numeric: tabular-nums;
    }
    @media (max-width: 759px) {
      .entry {
        min-height: var(--voltgate-layout-touch);
      }
    }
  `;
  declare ctx: ViewContext;
  /** Ausgeblendete Reihen in der Reihenfolge des Menüs; ohne Eintrag ist nichts zu sehen */
  declare entries: HiddenSeries[];
  declare open: boolean;
  private listeners: AbortController | undefined;
  /** Nach dem Einblenden den Fokus im Menü halten: Platz des gewählten Eintrags */
  private chosen: number | null = null;

  constructor() {
    super();
    this.entries = [];
    this.open = false;
  }

  /** Fokus auf den Knopf, z. B. wenn die letzte Pill verschwindet */
  override focus(): void {
    void this.updateComplete.then(() => this.query(".more")?.focus());
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.listeners?.abort();
    this.open = false;
  }

  protected override willUpdate(): void {
    if (this.entries.length === 0) this.open = false;
  }

  protected override updated(changed: PropertyValues<this>): void {
    if (changed.has("open")) this.listen();
    if (!changed.has("entries") || this.chosen === null) return;
    const next = [...this.renderRoot.querySelectorAll<HTMLElement>(".entry")];
    next[Math.min(this.chosen, next.length - 1)]?.focus();
    this.chosen = null;
  }

  override render() {
    const count = this.entries.length;
    if (count === 0) return nothing;
    const key = count === 1 ? "moreOne" : "more";
    return html`<button
        class="more"
        aria-expanded=${this.open}
        @click=${() => (this.open = !this.open)}
      >
        +${this.ctx.t(`view-history.readout.${key}`, { count })}
        <voltgate-icon name="chev-d" size="11" stroke="2.4"></voltgate-icon>
      </button>
      ${this.open ? this.renderMenu() : nothing}`;
  }

  private renderMenu() {
    const title = this.ctx.t("view-history.day.show");
    const rows = String(Math.ceil(this.entries.length / 2));
    return html`<div class="menu" role="group" aria-label=${title}>
      <div class="title" aria-hidden="true">${title}</div>
      <div class="entries" style=${styleMap({ "--rows": rows })}>
        ${this.entries.map((entry, index) => this.renderEntry(entry, index))}
      </div>
    </div>`;
  }

  private renderEntry({ id, label, color, wh }: HiddenSeries, index: number) {
    return html`<button class="entry" data-series=${id} @click=${() => this.show(id, index)}>
      <span class="dot" style=${styleMap({ background: toneColor(color) })}></span>
      <span class="label" title=${label}>${label}</span>
      ${wh === null ? nothing : html`<span class="energy">${this.energy(wh)}</span>`}
    </button>`;
  }

  private energy(wh: number): string {
    const value = formatValue(wh, "Wh", this.ctx.locale());
    return `${value.number} ${value.unit}`;
  }

  private show(id: string, index: number): void {
    this.chosen = index;
    this.dispatchEvent(new CustomEvent<SeriesShowDetail>("series-show", { detail: { id } }));
  }

  /** Solange das Menü offen ist: Esc und Klick daneben schließen */
  private listen(): void {
    this.listeners?.abort();
    if (!this.open) return;
    this.listeners = new AbortController();
    const { signal } = this.listeners;
    document.addEventListener("pointerdown", this.onPointer, { signal });
    document.addEventListener("keydown", this.onKey, { signal });
  }

  private readonly onPointer = (event: PointerEvent) => {
    if (!event.composedPath().includes(this)) this.open = false;
  };

  private readonly onKey = (event: KeyboardEvent) => {
    if (event.key !== "Escape") return;
    this.open = false;
    this.focus();
  };

  private query(selector: string): HTMLElement | null {
    return this.renderRoot.querySelector<HTMLElement>(selector);
  }
}

customElements.define("view-history-series-menu", HistorySeriesMenu);
