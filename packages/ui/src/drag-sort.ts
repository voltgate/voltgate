// Anordnen per Drag-and-Drop mit der Maus (HTML Drag and Drop): Einträge tragen `data-sort-group`,
// `data-sort-key` und beim Anordnen `draggable="true"`. Sonst ändert sich die Darstellung nicht;
// während des Ziehens zeigt eine dünne Linie, wo der Eintrag landet. Verschachtelte Gruppen (z. B.
// Geräte in einer verschiebbaren Karte) stören sich nicht: Es zählt der innerste Eintrag.
import type { ReactiveController, ReactiveControllerHost } from "lit";

/** `x`: nebeneinander (Zeilen, Raster), `y`: untereinander (Listen) */
export type SortAxis = "x" | "y";

export interface SortBox {
  key: string;
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** Landeplatz: vor oder hinter dem Eintrag `key` */
export interface DropTarget {
  key: string;
  before: boolean;
}

/** Gespeicherte Reihenfolge zuerst, übrige (neue) danach in ihrer Standardreihenfolge */
export function applyOrder<T>(
  items: readonly T[],
  keyOf: (item: T) => string,
  order: readonly string[],
): T[] {
  const rank = (item: T, index: number) => {
    const at = order.indexOf(keyOf(item));
    return at === -1 ? order.length + index : at;
  };
  return items
    .map((item, index) => ({ item, rank: rank(item, index) }))
    .sort((a, b) => a.rank - b.rank)
    .map((entry) => entry.item);
}

/** `key` an den Landeplatz verschieben; unbekannte Schlüssel lassen die Reihenfolge unverändert */
export function moveKey(keys: readonly string[], key: string, target: DropTarget): string[] {
  const rest = keys.filter((each) => each !== key);
  const at = rest.indexOf(target.key);
  if (key === target.key || at === -1 || rest.length === keys.length) return [...keys];
  rest.splice(target.before ? at : at + 1, 0, key);
  return rest;
}

function distance(box: SortBox, x: number, y: number): number {
  const dx = Math.max(box.left - x, 0, x - box.right);
  const dy = Math.max(box.top - y, 0, y - box.bottom);
  return dx * dx + dy * dy;
}

/** Nächster Eintrag zum Zeiger; davor, wenn der Zeiger in seiner ersten Hälfte steht */
export function dropTarget(
  boxes: readonly SortBox[],
  x: number,
  y: number,
  axis: SortAxis,
): DropTarget | null {
  let best: SortBox | undefined;
  for (const box of boxes) if (!best || distance(box, x, y) < distance(best, x, y)) best = box;
  if (!best) return null;
  const before = axis === "x" ? x < (best.left + best.right) / 2 : y < (best.top + best.bottom) / 2;
  return { key: best.key, before };
}

export interface DragSortOptions {
  /** Wert von `data-sort-group` der Einträge */
  group: string;
  axis: SortAxis;
  /** Neue Reihenfolge der Schlüssel nach dem Ablegen (nur bei einer Änderung) */
  onReorder: (order: string[]) => void;
}

type SortHost = ReactiveControllerHost & { renderRoot: HTMLElement | DocumentFragment };

/** Hört auf dem `renderRoot` des Elements; die Einträge liegen in diesem Root */
export class DragSortController implements ReactiveController {
  private dragging: HTMLElement | null = null;
  private target: DropTarget | null = null;
  private line: HTMLElement | null = null;

  constructor(
    private readonly host: SortHost,
    private readonly options: DragSortOptions,
  ) {
    host.addController(this);
  }

  hostConnected(): void {
    const root = this.host.renderRoot;
    root.addEventListener("dragstart", this.onStart as EventListener);
    root.addEventListener("dragover", this.onOver as EventListener);
    root.addEventListener("drop", this.onDrop as EventListener);
    root.addEventListener("dragend", this.onEnd);
  }

  hostDisconnected(): void {
    const root = this.host.renderRoot;
    root.removeEventListener("dragstart", this.onStart as EventListener);
    root.removeEventListener("dragover", this.onOver as EventListener);
    root.removeEventListener("drop", this.onDrop as EventListener);
    root.removeEventListener("dragend", this.onEnd);
    this.reset();
  }

  /** Einträge der Gruppe in der Reihenfolge des DOM */
  private items(): HTMLElement[] {
    const selector = `[data-sort-group="${this.options.group}"]`;
    return [...this.host.renderRoot.querySelectorAll<HTMLElement>(selector)];
  }

  /** Innerster Eintrag unter dem Zeiger, nur aus der eigenen Gruppe und nur beim Anordnen */
  private itemOf(event: Event): HTMLElement | null {
    const item = event
      .composedPath()
      .find(
        (node): node is HTMLElement => node instanceof HTMLElement && "sortKey" in node.dataset,
      );
    const draggable = item?.getAttribute("draggable") === "true";
    return item?.dataset.sortGroup === this.options.group && draggable ? item : null;
  }

  private readonly onStart = (event: DragEvent) => {
    const item = this.itemOf(event);
    if (!item) return;
    this.dragging = item;
    event.dataTransfer?.setData("text/plain", item.dataset.sortKey ?? "");
    if (event.dataTransfer) event.dataTransfer.effectAllowed = "move";
    item.style.opacity = "0.4";
  };

  private readonly onOver = (event: DragEvent) => {
    if (!this.dragging) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
    const boxes = this.items().map(boxOf);
    this.target = dropTarget(boxes, event.clientX, event.clientY, this.options.axis);
    this.showLine();
  };

  private readonly onDrop = (event: DragEvent) => {
    if (!this.dragging) return;
    event.preventDefault();
    const keys = this.items().map((item) => item.dataset.sortKey ?? "");
    const key = this.dragging.dataset.sortKey ?? "";
    const order = this.target ? moveKey(keys, key, this.target) : keys;
    this.reset();
    if (order.join("\n") !== keys.join("\n")) this.options.onReorder(order);
  };

  private readonly onEnd = () => this.reset();

  private reset(): void {
    if (this.dragging) this.dragging.style.opacity = "";
    this.line?.remove();
    Object.assign(this, { dragging: null, target: null, line: null });
  }

  /** Linie in der Mitte des Abstands vor bzw. hinter dem Ziel */
  private showLine(): void {
    const item = this.items().find((each) => each.dataset.sortKey === this.target?.key);
    if (!item || !this.target) return;
    const line = (this.line ??= this.createLine());
    Object.assign(line.style, lineBox(item, this.target.before, this.options.axis));
  }

  private createLine(): HTMLElement {
    const line = document.createElement("div");
    line.setAttribute("data-testid", "drop-line");
    line.setAttribute("aria-hidden", "true");
    line.style.cssText =
      "position:fixed;z-index:1000;pointer-events:none;border-radius:2px;" +
      "background:var(--voltgate-color-primary)";
    this.host.renderRoot.appendChild(line);
    return line;
  }
}

function boxOf(item: HTMLElement): SortBox {
  const { left, top, right, bottom } = item.getBoundingClientRect();
  return { key: item.dataset.sortKey ?? "", left, top, right, bottom };
}

/** Lage der Linie (3 px) für `style` */
function lineBox(item: HTMLElement, before: boolean, axis: SortAxis): Record<string, string> {
  const rect = item.getBoundingClientRect();
  const style = getComputedStyle(item.parentElement ?? item);
  const half = (Number.parseFloat(axis === "x" ? style.columnGap : style.rowGap) || 0) / 2;
  const px = (value: number) => `${Math.round(value)}px`;
  if (axis === "x") {
    const x = before ? rect.left - half : rect.right + half;
    return { left: px(x - 1.5), top: px(rect.top), width: "3px", height: px(rect.height) };
  }
  const y = before ? rect.top - half : rect.bottom + half;
  return { left: px(rect.left), top: px(y - 1.5), width: px(rect.width), height: "3px" };
}
