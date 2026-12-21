import type { ViewInfo } from "@voltgate/sdk/schema";
import { afterEach, describe, expect, it } from "vitest";
import { viewStore } from "../src/addon-loader.js";
import type { VoltgateSlot } from "../src/slot-host.js";
import "../src/slot-host.js";

const card = (addon: string): ViewInfo => ({
  ...{ addon, slot: "dashboard.card", element: `${addon}-card` },
  ...{ module: `/addons/${addon}/1.0.0/card.js`, requires: [], order: 500 },
});

customElements.define("x-card", class extends HTMLElement {});
customElements.define("y-card", class extends HTMLElement {});
Object.assign(viewStore, { views: [card("x"), card("y")], capabilities: [], loaded: true });

async function mount(props: Partial<VoltgateSlot> = {}) {
  const slot = document.createElement("voltgate-slot") as VoltgateSlot;
  Object.assign(slot, { name: "dashboard.card", ...props });
  const lead = document.createElement("div");
  lead.slot = "lead";
  slot.append(lead);
  document.body.append(slot);
  await slot.updateComplete;
  return slot;
}

const cells = (slot: VoltgateSlot) => [
  ...slot.shadowRoot!.querySelectorAll<HTMLElement>('[data-sort-group="cards"]'),
];
const keys = (slot: VoltgateSlot) => cells(slot).map((cell) => cell.dataset.sortKey);

/** Drag-Ereignis mit Zeigerposition (happy-dom kennt kein DataTransfer) */
function drag(target: Element, type: string, x = 0) {
  const event = new Event(type, { bubbles: true, composed: true, cancelable: true });
  Object.assign(event, { clientX: x, clientY: 10 });
  target.dispatchEvent(event);
}

afterEach(() => document.body.replaceChildren());

describe("<voltgate-slot name=dashboard.card>", () => {
  it("Zellen in der vorgegebenen Reihenfolge, „Heute“ (lead) standardmäßig vorn", async () => {
    const slot = await mount();
    expect(keys(slot)).toEqual(["lead", "x/x-card", "y/y-card"]);
    expect(cells(slot)[0]?.querySelector("slot")?.name).toBe("lead");
    slot.order = ["y/y-card", "lead"];
    await slot.updateComplete;
    expect(keys(slot)).toEqual(["y/y-card", "lead", "x/x-card"]);
  });

  it("ohne Anordnen nicht ziehbar, sonst meldet Ablegen die neue Reihenfolge", async () => {
    const slot = await mount();
    expect(slot.shadowRoot!.querySelector('[draggable="true"]')).toBeNull();
    slot.arranging = true;
    await slot.updateComplete;
    expect(cells(slot).every((cell) => cell.getAttribute("draggable") === "true")).toBe(true);
    cells(slot).forEach((cell, index) => {
      const left = index * 120;
      cell.getBoundingClientRect = () =>
        ({ left, right: left + 100, top: 0, bottom: 50 }) as DOMRect;
    });
    const orders: string[][] = [];
    slot.addEventListener("voltgate-reorder", (event) =>
      orders.push((event as CustomEvent<{ order: string[] }>).detail.order),
    );
    const [lead, , y] = cells(slot);
    drag(y, "dragstart");
    drag(lead, "dragover", 10);
    drag(lead, "drop", 10);
    expect(orders).toEqual([["y/y-card", "lead", "x/x-card"]]);
  });

  it("„Heute“ (Inhalt von lead) ist beim Anordnen selbst ziehbar", async () => {
    const slot = await mount();
    const lead = slot.querySelector<HTMLElement>('[slot="lead"]')!;
    expect(lead.hasAttribute("draggable")).toBe(false);
    slot.arranging = true;
    await slot.updateComplete;
    expect(lead.getAttribute("draggable")).toBe("true");
    slot.arranging = false;
    await slot.updateComplete;
    expect(lead.hasAttribute("draggable")).toBe(false);
  });

  it("gibt Karten Anordnen und ihre Einstellungen und meldet Änderungen mit dem Schlüssel", async () => {
    const options = { days: 2 };
    const slot = await mount({ cardOptions: { "x/x-card": options } });
    const [x, y] = ["x-card", "y-card"].map(
      (tag) => slot.shadowRoot!.querySelector(tag) as HTMLElement & Record<string, unknown>,
    );
    expect(x?.options).toBe(options);
    expect(y?.options).toEqual({});
    expect(x?.arranging).toBe(false);
    slot.arranging = true;
    await slot.updateComplete;
    expect(x?.arranging).toBe(true);
    const changes: unknown[] = [];
    let leaked = 0;
    slot.addEventListener("voltgate-card-options", (event) =>
      changes.push((event as CustomEvent).detail),
    );
    document.body.addEventListener("voltgate-card-options", () => (leaked += 1));
    const detail = { options: { days: 1 } };
    y?.dispatchEvent(
      new CustomEvent("voltgate-card-options", { detail, bubbles: true, composed: true }),
    );
    expect(changes).toEqual([{ key: "y/y-card", options: { days: 1 } }]);
    // Das Ereignis der Karte endet am Slot; nach außen geht nur das mit dem Schlüssel (nicht bubbelnd)
    expect(leaked).toBe(0);
  });
});
