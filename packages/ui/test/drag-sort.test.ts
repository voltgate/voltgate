import { html, LitElement, nothing } from "lit";
import { describe, expect, it } from "vitest";
import {
  applyOrder,
  DragSortController,
  dropTarget,
  moveKey,
  type SortBox,
} from "../src/drag-sort.js";

const box = (key: string, left: number, top: number, width = 100, height = 50): SortBox => ({
  ...{ key, left, top },
  ...{ right: left + width, bottom: top + height },
});

describe("Anordnen per Drag-and-Drop", () => {
  it("applyOrder: gespeicherte zuerst, neue in Standardreihenfolge dahinter", () => {
    const keys = ["pv", "consumption", "battery", "grid"];
    expect(applyOrder(keys, (key) => key, ["grid", "pv"])).toEqual([
      "grid",
      "pv",
      "consumption",
      "battery",
    ]);
    expect(applyOrder(keys, (key) => key, [])).toEqual(keys);
    expect(applyOrder(["a"], (key) => key, ["weg", "a"])).toEqual(["a"]);
  });

  it("moveKey: vor oder hinter das Ziel, sonst unverändert", () => {
    const keys = ["a", "b", "c", "d"];
    expect(moveKey(keys, "a", { key: "c", before: false })).toEqual(["b", "c", "a", "d"]);
    expect(moveKey(keys, "d", { key: "a", before: true })).toEqual(["d", "a", "b", "c"]);
    expect(moveKey(keys, "b", { key: "b", before: true })).toEqual(keys);
    expect(moveKey(keys, "x", { key: "a", before: true })).toEqual(keys);
    expect(moveKey(keys, "a", { key: "x", before: true })).toEqual(keys);
  });

  it("dropTarget: nächster Eintrag, nebeneinander nach x, untereinander nach y", () => {
    const row = [box("a", 0, 0), box("b", 120, 0), box("c", 240, 0)];
    expect(dropTarget(row, 130, 20, "x")).toEqual({ key: "b", before: true });
    expect(dropTarget(row, 200, 20, "x")).toEqual({ key: "b", before: false });
    // Im Abstand zwischen zwei Einträgen zählt der nähere
    expect(dropTarget(row, 232, 20, "x")).toEqual({ key: "c", before: true });
    // Raster: die zweite Zeile wählt nach y
    const grid = [...row, box("d", 0, 70)];
    expect(dropTarget(grid, 90, 110, "x")).toEqual({ key: "d", before: false });
    const list = [box("a", 0, 0), box("b", 0, 50)];
    expect(dropTarget(list, 50, 60, "y")).toEqual({ key: "b", before: true });
    expect(dropTarget(list, 50, 99, "y")).toEqual({ key: "b", before: false });
    expect(dropTarget([], 0, 0, "x")).toBeNull();
  });
});

describe("DragSortController", () => {
  /** Drei Einträge nebeneinander (je 100 px, 20 px Abstand), im dritten eine verschachtelte Gruppe */
  class SortHost extends LitElement {
    static override properties = { arranging: { type: Boolean } };
    declare arranging: boolean;
    orders: string[][] = [];
    constructor() {
      super();
      this.arranging = true;
      new DragSortController(this, {
        ...{ group: "row", axis: "x" },
        onReorder: (order) => this.orders.push(order),
      });
    }
    override render() {
      const drag = this.arranging ? "true" : nothing;
      return ["a", "b", "c"].map(
        (key) =>
          html`<div data-sort-group="row" data-sort-key=${key} draggable=${drag}>
            ${
              key === "c"
                ? html`<span data-sort-group="inner" data-sort-key="x" draggable="true">x</span>`
                : key
            }
          </div>`,
      );
    }
  }
  customElements.define("test-sort-host", SortHost);

  async function mount() {
    const host = document.createElement("test-sort-host") as SortHost;
    document.body.append(host);
    await host.updateComplete;
    const items = [...host.shadowRoot!.querySelectorAll<HTMLElement>('[data-sort-group="row"]')];
    items.forEach((item, index) => {
      const left = index * 120;
      item.getBoundingClientRect = () =>
        ({ left, right: left + 100, top: 0, bottom: 50 }) as DOMRect;
    });
    return { host, items, root: host.shadowRoot! };
  }

  /** Drag-Ereignis mit Zeigerposition (happy-dom kennt kein DataTransfer) */
  function drag(target: Element, type: string, x = 0) {
    const event = new Event(type, { bubbles: true, composed: true, cancelable: true });
    Object.assign(event, { clientX: x, clientY: 20 });
    target.dispatchEvent(event);
    return event;
  }

  it("verschiebt per Ziehen und Ablegen und zeigt dabei eine Linie", async () => {
    const { host, items, root } = await mount();
    drag(items[2], "dragstart");
    const over = drag(items[0], "dragover", 30);
    expect(over.defaultPrevented).toBe(true);
    const line = root.querySelector<HTMLElement>('[data-testid="drop-line"]');
    expect(line?.style.width).toBe("3px");
    drag(items[0], "drop", 30);
    expect(host.orders).toEqual([["c", "a", "b"]]);
    expect(root.querySelector('[data-testid="drop-line"]')).toBeNull();
    host.remove();
  });

  it("ohne Anordnen, an derselben Stelle oder aus einer inneren Gruppe nichts", async () => {
    const { host, items, root } = await mount();
    drag(items[0], "dragstart");
    drag(items[0], "dragover", 20);
    drag(items[0], "drop", 20);
    drag(root.querySelector('[data-sort-key="x"]')!, "dragstart");
    expect(drag(items[0], "dragover", 20).defaultPrevented).toBe(false);
    host.arranging = false;
    await host.updateComplete;
    drag(items[1], "dragstart");
    expect(drag(items[0], "dragover", 20).defaultPrevented).toBe(false);
    expect(host.orders).toEqual([]);
    host.remove();
  });
});
