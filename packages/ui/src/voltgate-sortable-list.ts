// Sortierbare Liste: Ziehen am Griff mit Maus oder Finger (Pointer Events), Tastatur mit Leertaste
// zum Greifen, Pfeiltasten zum Verschieben und Escape zum Abbrechen; Ereignis `voltgate-reorder`.
// Rendert ins Light DOM, damit die Stile des Elternelements für die Einträge gelten.
import { html, LitElement, type TemplateResult } from "lit";
import { repeat } from "lit/directives/repeat.js";
import { defineElement } from "./define.js";
import "./voltgate-icon.js";

export interface ReorderDetail {
  order: string[];
}

export class VoltgateSortableList<T = unknown> extends LitElement {
  static override properties = {
    items: { attribute: false },
    keyOf: { attribute: false },
    renderItem: { attribute: false },
    handleLabel: { type: String, attribute: "handle-label" },
    grabbed: { state: true },
  };
  declare items: T[];
  declare keyOf: (item: T) => string;
  declare renderItem: (item: T) => TemplateResult;
  /** Zugänglicher Name des Griffs, z. B. „Verschieben“ */
  declare handleLabel: string;
  declare grabbed: string | null;
  private orderBefore: string[] = [];
  private dragging: string | null = null;

  constructor() {
    super();
    this.items = [];
    this.keyOf = (item) => String(item);
    this.renderItem = (item) => html`${String(item)}`;
    this.handleLabel = "";
    this.grabbed = null;
  }

  protected override createRenderRoot(): HTMLElement | DocumentFragment {
    return this;
  }

  override render() {
    return html`<ul
      style="list-style:none;margin:0;padding:0;display:grid;gap:var(--voltgate-space-2)"
    >
      ${repeat(this.items, this.keyOf, (item) => this.renderEntry(item))}
    </ul>`;
  }

  private renderEntry(item: T) {
    const key = this.keyOf(item);
    const active = this.grabbed === key || this.dragging === key;
    return html`<li
      data-id=${key}
      style="display:flex;align-items:center;gap:var(--voltgate-space-2);${active ? "opacity:0.6" : ""}"
    >
      ${this.renderHandle(key)}
      <div style="flex:1;min-width:0">${this.renderItem(item)}</div>
    </li>`;
  }

  /** Griff zum Ziehen (Zeiger) und Greifen (Tastatur) */
  private renderHandle(key: string) {
    return html`<button
      type="button"
      class="voltgate-sort-handle"
      aria-label=${this.handleLabel}
      aria-pressed=${this.grabbed === key}
      style="display:inline-flex;touch-action:none;cursor:grab;font:inherit;background:none;border:none;padding:var(--voltgate-space-2);color:var(--voltgate-color-muted)"
      @pointerdown=${(event: PointerEvent) => this.startDrag(event, key)}
      @pointermove=${(event: PointerEvent) => this.moveDrag(event)}
      @pointerup=${() => this.endDrag()}
      @pointercancel=${() => this.endDrag()}
      @keydown=${(event: KeyboardEvent) => this.onKey(event, key)}
    >
      <voltgate-icon name="grip" size="18"></voltgate-icon>
    </button>`;
  }

  private keys(): string[] {
    return this.items.map((item) => this.keyOf(item));
  }

  private startDrag(event: PointerEvent, key: string): void {
    this.dragging = key;
    this.orderBefore = this.keys();
    (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
    this.requestUpdate();
  }

  /** Eintrag an die Stelle unter dem Zeiger schieben (Mitte der anderen Einträge als Grenze) */
  private moveDrag(event: PointerEvent): void {
    if (this.dragging === null) return;
    const rows = [...this.querySelectorAll<HTMLElement>(":scope > ul > li")];
    const target = rows.findIndex((row) => {
      const rect = row.getBoundingClientRect();
      return event.clientY < rect.top + rect.height / 2;
    });
    // Einfügestelle in der Liste vor dem Verschieben; ohne Treffer ans Ende
    const index = target === -1 ? rows.length : target;
    const from = this.keys().indexOf(this.dragging);
    this.move(from, index > from ? index - 1 : index);
  }

  private endDrag(): void {
    if (this.dragging === null) return;
    this.dragging = null;
    this.commit();
  }

  private onKey(event: KeyboardEvent, key: string): void {
    if (event.key === " " || event.key === "Enter") {
      event.preventDefault();
      this.toggleGrab(key);
    } else if (this.grabbed === key && (event.key === "ArrowUp" || event.key === "ArrowDown")) {
      event.preventDefault();
      const from = this.keys().indexOf(key);
      this.move(from, from + (event.key === "ArrowUp" ? -1 : 1));
      void this.updateComplete.then(() => this.focusHandle(key));
    } else if (event.key === "Escape") this.cancelGrab();
  }

  private toggleGrab(key: string): void {
    if (this.grabbed === key) {
      this.grabbed = null;
      this.commit();
      return;
    }
    this.grabbed = key;
    this.orderBefore = this.keys();
  }

  /** Abbrechen stellt die Reihenfolge vor dem Greifen wieder her */
  private cancelGrab(): void {
    if (this.grabbed === null) return;
    const order = this.orderBefore;
    this.items = [...this.items].sort(
      (a, b) => order.indexOf(this.keyOf(a)) - order.indexOf(this.keyOf(b)),
    );
    this.grabbed = null;
  }

  private move(from: number, to: number): void {
    if (from < 0 || to < 0 || to >= this.items.length || from === to) return;
    const items = [...this.items];
    const [item] = items.splice(from, 1);
    if (item !== undefined) items.splice(to, 0, item);
    this.items = items;
  }

  private commit(): void {
    const order = this.keys();
    if (order.join("\n") === this.orderBefore.join("\n")) return;
    this.dispatchEvent(
      new CustomEvent<ReorderDetail>("voltgate-reorder", {
        detail: { order },
        bubbles: true,
        composed: true,
      }),
    );
  }

  private focusHandle(key: string): void {
    this.querySelector<HTMLElement>(
      `li[data-id="${CSS.escape(key)}"] .voltgate-sort-handle`,
    )?.focus();
  }
}

defineElement("voltgate-sortable-list", VoltgateSortableList);
