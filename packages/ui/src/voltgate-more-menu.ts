// Knopf „+9 weitere“ hinter Pills (Reihen im Verlauf, Mehrfachauswahl im Formular), darunter ein Menü mit
// den nicht gewählten Einträgen. Ein Klick meldet `voltgate-change` mit `{value}`, das Menü bleibt für
// weitere offen; Esc und ein Klick daneben schließen es. Es liegt am nächsten positionierten Vorfahren
// (`position: relative`), damit es auch schmal in die Karte passt.
import { css, html, LitElement, nothing, type PropertyValues } from "lit";
import { styleMap } from "lit/directives/style-map.js";
import { defineElement } from "./define.js";
import { toneColor } from "./tone.js";
import "./voltgate-icon.js";

/** Eintrag des Menüs: optional Punkt in einer Farbe (Token-Name) und Wert rechts */
export interface MoreMenuEntry {
  value: string;
  label: string;
  color?: string;
  detail?: string;
}

export class VoltgateMoreMenu extends LitElement {
  static override properties = {
    entries: { attribute: false },
    label: { type: String },
    heading: { type: String },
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
    /* Tippfläche 40 px hoch, ohne dass der Knopf höher wird als die Pills daneben */
    @media (pointer: coarse) {
      .more {
        position: relative;
      }
      .more::before {
        content: "";
        position: absolute;
        inset: -6px 0;
      }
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
    .detail {
      color: var(--voltgate-color-muted);
      font-variant-numeric: tabular-nums;
    }
    @media (max-width: 759px) {
      .entry {
        min-height: var(--voltgate-layout-touch);
      }
    }
  `;
  /** Einträge in der Reihenfolge des Menüs; ohne Eintrag ist nichts zu sehen */
  declare entries: MoreMenuEntry[];
  /** Text des Knopfs, z. B. „+9 weitere“ */
  declare label: string;
  /** Überschrift des Menüs, z. B. „Einblenden“ */
  declare heading: string;
  declare open: boolean;
  private listeners: AbortController | undefined;
  /** Nach der Auswahl den Fokus im Menü halten: Platz des gewählten Eintrags */
  private chosen: number | null = null;

  constructor() {
    super();
    this.entries = [];
    this.label = "";
    this.heading = "";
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
    if (this.entries.length === 0) return nothing;
    return html`<button
        type="button"
        class="more"
        aria-expanded=${this.open}
        @click=${() => (this.open = !this.open)}
      >
        ${this.label}
        <voltgate-icon name="chev-d" size="11" stroke="2.4"></voltgate-icon>
      </button>
      ${this.open ? this.renderMenu() : nothing}`;
  }

  private renderMenu() {
    const rows = String(Math.ceil(this.entries.length / 2));
    return html`<div class="menu" role="group" aria-label=${this.heading}>
      <div class="title" aria-hidden="true">${this.heading}</div>
      <div class="entries" style=${styleMap({ "--rows": rows })}>
        ${this.entries.map((entry, index) => this.renderEntry(entry, index))}
      </div>
    </div>`;
  }

  private renderEntry({ value, label, color, detail }: MoreMenuEntry, index: number) {
    const dot = () =>
      html`<span class="dot" style=${styleMap({ background: toneColor(color ?? "") })}></span>`;
    return html`<button
      type="button"
      class="entry"
      data-value=${value}
      @click=${() => this.choose(value, index)}
    >
      ${color === undefined ? nothing : dot()}
      <span class="label" title=${label}>${label}</span>
      ${detail === undefined ? nothing : html`<span class="detail">${detail}</span>`}
    </button>`;
  }

  private choose(value: string, index: number): void {
    this.chosen = index;
    this.dispatchEvent(new CustomEvent("voltgate-change", { detail: { value } }));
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
    // In einem Dialog schließt Esc nur das Menü, nicht den Dialog
    event.preventDefault();
    this.open = false;
    this.focus();
  };

  private query(selector: string): HTMLElement | null {
    return this.renderRoot.querySelector<HTMLElement>(selector);
  }
}

defineElement("voltgate-more-menu", VoltgateMoreMenu);
