import { html } from "lit";
import { afterEach, describe, expect, it } from "vitest";
import "../src/index.js";
import { chartConfig } from "../src/voltgate-chart.js";
import type { VoltgateModeSwitch } from "../src/voltgate-mode-switch.js";
import type { VoltgateSortableList } from "../src/voltgate-sortable-list.js";

afterEach(() => document.body.replaceChildren());

async function mount<T extends HTMLElement & { updateComplete: Promise<boolean> }>(
  tag: string,
  setup: (el: T) => void,
): Promise<T> {
  const el = document.createElement(tag) as T;
  setup(el);
  document.body.append(el);
  await el.updateComplete;
  return el;
}

describe("voltgate-mode-switch", () => {
  const options = ["off", "smart", "on"].map((value) => ({ value, label: value.toUpperCase() }));

  it("wählt per Klick und Pfeiltaste und meldet voltgate-change", async () => {
    const el = await mount<VoltgateModeSwitch>("voltgate-mode-switch", (e) => {
      e.options = options;
      e.value = "off";
      e.label = "Modus";
    });
    const changes: string[] = [];
    el.addEventListener("voltgate-change", (e) =>
      changes.push((e as CustomEvent<{ value: string }>).detail.value),
    );
    const buttons = el.shadowRoot!.querySelectorAll<HTMLButtonElement>("button");
    buttons[2].click();
    await el.updateComplete;
    expect(el.value).toBe("on");
    expect(buttons[2].getAttribute("aria-checked")).toBe("true");
    el.shadowRoot!.querySelector("[role=radiogroup]")!.dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }),
    );
    await el.updateComplete;
    expect(changes).toEqual(["on", "off"]);
  });
});

describe("voltgate-sortable-list", () => {
  async function list() {
    return mount<VoltgateSortableList<string>>("voltgate-sortable-list", (e) => {
      e.items = ["a", "b", "c"];
      e.keyOf = (item) => item;
      e.renderItem = (item) => html`<span>${item}</span>`;
    });
  }
  const press = (target: Element, key: string) =>
    target.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
  const handle = (el: Element, key: string) =>
    el.querySelector(`li[data-id="${key}"] .voltgate-sort-handle`)!;

  it("verschiebt mit Tastatur und meldet die neue Reihenfolge beim Ablegen", async () => {
    const el = await list();
    const orders: string[][] = [];
    el.addEventListener("voltgate-reorder", (e) =>
      orders.push((e as CustomEvent<{ order: string[] }>).detail.order),
    );
    press(handle(el, "a"), " ");
    press(handle(el, "a"), "ArrowDown");
    await el.updateComplete;
    press(handle(el, "a"), "ArrowDown");
    await el.updateComplete;
    expect(orders).toEqual([]);
    press(handle(el, "a"), " ");
    expect(orders).toEqual([["b", "c", "a"]]);
    expect([...el.querySelectorAll("li")].map((li) => li.dataset.id)).toEqual(["b", "c", "a"]);
  });

  it("stellt mit Escape die alte Reihenfolge wieder her", async () => {
    const el = await list();
    press(handle(el, "c"), "Enter");
    press(handle(el, "c"), "ArrowUp");
    await el.updateComplete;
    press(handle(el, "c"), "Escape");
    await el.updateComplete;
    expect(el.items).toEqual(["a", "b", "c"]);
  });

  it("ordnet beim Ziehen nach der Zeigerposition ein", async () => {
    const el = await list();
    const rows = [...el.querySelectorAll<HTMLElement>("li")];
    rows.forEach((row, index) => {
      row.getBoundingClientRect = () => ({ top: index * 40, height: 40 }) as DOMRect;
    });
    const orders: string[][] = [];
    el.addEventListener("voltgate-reorder", (e) =>
      orders.push((e as CustomEvent<{ order: string[] }>).detail.order),
    );
    const grip = handle(el, "a");
    grip.dispatchEvent(new PointerEvent("pointerdown", { pointerId: 1 }));
    grip.dispatchEvent(new PointerEvent("pointermove", { clientY: 200 }));
    grip.dispatchEvent(new PointerEvent("pointerup"));
    expect(orders).toEqual([["b", "c", "a"]]);
  });
});

describe("voltgate-chart", () => {
  it("nutzt Token-Farben, Sekunden und Einheiten in der Sprache", () => {
    const { options, data } = chartConfig({
      timestamps: [0, 60_000],
      series: [{ label: "PV", values: [1200, 5800], color: "pv" }],
      unit: "W",
      locale: "de",
      colorOf: (token) => `var(${token})`,
      width: 300,
      height: 150,
    });
    expect(data).toEqual([
      [0, 60],
      [1200, 5800],
    ]);
    expect(options.series[1]).toMatchObject({ label: "PV", stroke: "var(pv)" });
    const valueAxis = options.axes![1].values as (u: unknown, splits: number[]) => string[];
    expect(valueAxis(undefined, [5800])).toEqual(["5,8 kW"]);
  });
});
