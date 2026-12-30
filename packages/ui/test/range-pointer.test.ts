import { html, LitElement } from "lit";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  IDLE,
  RangePointerController,
  reducePointer,
  selectionOf,
  type PointerAction,
  type PointerState,
} from "../src/range-pointer.js";

const COUNT = 100;
const point = (index: number): PointerState => ({ active: index, range: null, anchor: null });
const span = (from: number, to: number, anchor: number | null = from): PointerState => ({
  ...{ active: null, range: { from, to }, anchor },
});
const reduce = (state: PointerState, action: PointerAction) => reducePointer(state, action, COUNT);

describe("reducePointer: Punkt", () => {
  it.each<[string, PointerState, PointerAction, PointerState]>([
    ["Zeiger setzt den Punkt", IDLE, { type: "hover", index: 7 }, point(7)],
    ["Zeiger über dem Rand", IDLE, { type: "hover", index: 500 }, point(99)],
    ["Zeiger unter dem Rand", IDLE, { type: "hover", index: -3 }, point(0)],
    ["Verlassen", point(7), { type: "leave" }, IDLE],
    ["Taste bewegt", point(7), { type: "move", by: 5 }, point(12)],
    ["Taste bis zum Anfang", point(3), { type: "move", by: -5 }, point(0)],
    ["Taste bis zum Ende", point(97), { type: "move", by: 5 }, point(99)],
    ["Pos1", point(50), { type: "move", by: -Infinity }, point(0)],
    ["Ende", point(50), { type: "move", by: Infinity }, point(99)],
    ["erste Taste nach rechts", IDLE, { type: "move", by: 5 }, point(0)],
    ["erste Taste nach links", IDLE, { type: "move", by: -5 }, point(99)],
    ["Ende ohne Punkt", IDLE, { type: "move", by: Infinity }, point(99)],
    ["Esc", point(7), { type: "clear" }, IDLE],
  ])("%s", (_name, before, action, after) => {
    expect(reduce(before, action)).toEqual(after);
  });

  it.each<[string, PointerAction]>([
    ["Zeiger", { type: "hover", index: 50 }],
    ["Verlassen", { type: "leave" }],
    ["Taste", { type: "move", by: 1 }],
  ])("%s lässt einen Zeitraum stehen", (_name, action) => {
    const state = span(10, 20);
    expect(reduce(state, action)).toBe(state);
  });

  it("Esc hebt den Zeitraum auf", () => {
    expect(reduce(span(10, 20), { type: "clear" })).toEqual(IDLE);
  });

  it("ohne Änderung derselbe Zustand, ohne Werte leer", () => {
    const state = point(7);
    expect(reduce(state, { type: "hover", index: 7 })).toBe(state);
    expect(reducePointer(state, { type: "hover", index: 7 }, 0)).toBe(IDLE);
  });

  it("selectionOf: Zeitraum vor Punkt", () => {
    expect(selectionOf(IDLE)).toBeNull();
    expect(selectionOf(point(3))).toEqual({ kind: "point", index: 3 });
    expect(selectionOf(span(3, 9))).toEqual({ kind: "range", from: 3, to: 9 });
  });
});

describe("reducePointer: Zeitraum", () => {
  const drag = (anchor: number, index: number): PointerAction => ({ type: "drag", anchor, index });
  const extend = (by: number): PointerAction => ({ type: "move", by, extend: true });

  it.each<[string, PointerState, PointerAction, PointerState]>([
    ["Ziehen nach rechts", point(10), drag(10, 20), span(10, 20)],
    ["Ziehen nach links", point(10), drag(10, 4), span(4, 10, 10)],
    ["Ziehen über den Rand", point(10), drag(10, 400), span(10, 99)],
    ["neuer Zeitraum ersetzt den alten", span(10, 20), drag(50, 60), span(50, 60)],
    ["zurück zum Anfang gezogen", span(10, 20), drag(10, 10), point(10)],
    ["Klick setzt den Punkt", IDLE, { type: "click", index: 7 }, point(7)],
    ["Klick hebt den Zeitraum auf", span(10, 20), { type: "click", index: 15 }, point(15)],
    ["Umschalt ab dem Punkt", point(10), extend(5), span(10, 15)],
    ["Umschalt nach links ab dem Punkt", point(10), extend(-5), span(5, 10, 10)],
    ["Umschalt bewegt das freie Ende", span(10, 20), extend(5), span(10, 25)],
    ["Umschalt bewegt das linke Ende", span(5, 10, 10), extend(-5), span(0, 10, 10)],
    ["Umschalt über das feste Ende", span(10, 12), extend(-5), span(7, 10, 10)],
    ["Umschalt zurück auf das feste Ende", span(10, 15), extend(-5), point(10)],
    ["Umschalt+Ende", point(10), extend(Infinity), span(10, 99)],
    ["Umschalt ohne Punkt setzt erst den Punkt", IDLE, extend(5), point(0)],
    ["von außen gesetzt: das rechte Ende ist frei", span(10, 20, null), extend(5), span(10, 25)],
  ])("%s", (_name, before, action, after) => {
    expect(reduce(before, action)).toEqual(after);
  });

  it("ohne Änderung derselbe Zustand", () => {
    const state = span(10, 20);
    expect(reduce(state, drag(10, 20))).toBe(state);
    const edge = span(10, 99);
    expect(reduce(edge, extend(5))).toBe(edge);
  });
});

/** Element mit 100 Werten auf 1000 px: 10 px je Wert */
class PointerHost extends LitElement {
  changes: PointerState[] = [];
  readonly pointer = new RangePointerController(this, {
    target: () => this.renderRoot?.querySelector<HTMLElement>("div") ?? null,
    count: () => COUNT,
    indexAt: (x) => Math.floor(x / 10),
    step: () => 5,
    onChange: (state) => this.changes.push(state),
  });
  override render() {
    return html`<div tabindex="0"></div>`;
  }
}
customElements.define("test-pointer-host", PointerHost);

async function mount() {
  const el = document.createElement("test-pointer-host") as PointerHost;
  document.body.append(el);
  await el.updateComplete;
  const target = el.shadowRoot!.querySelector("div")!;
  const send = (type: string, x = 0, init: PointerEventInit = {}) => {
    const event = new PointerEvent(type, {
      ...{ clientX: x, pointerId: 1, isPrimary: true, pointerType: "mouse", bubbles: true },
      ...{ cancelable: true, ...init },
    });
    target.dispatchEvent(event);
    return event;
  };
  const key = (name: string, init: KeyboardEventInit = {}) => {
    const event = new KeyboardEvent("keydown", { key: name, cancelable: true, ...init });
    target.dispatchEvent(event);
    return event;
  };
  return { el, target, send, key, state: () => el.pointer.state };
}

afterEach(() => document.body.replaceChildren());

describe("RangePointerController", () => {
  it("Maus bewegt den Punkt, Verlassen entfernt ihn", async () => {
    const { el, send, state } = await mount();
    send("pointermove", 123);
    expect(state()).toEqual(point(12));
    send("pointermove", 125);
    expect(el.changes).toHaveLength(1);
    send("pointerleave");
    expect(state()).toEqual(IDLE);
  });

  it("Pfeile, Bild auf/ab, Pos1, Ende und Esc", async () => {
    const { key, state } = await mount();
    const press = (name: string) => {
      const event = key(name);
      return [state().active, event.defaultPrevented];
    };
    expect(press("Home")).toEqual([0, true]);
    expect(press("ArrowRight")).toEqual([5, true]);
    expect(press("ArrowUp")).toEqual([10, true]);
    expect(press("ArrowLeft")).toEqual([5, true]);
    expect(press("ArrowDown")).toEqual([0, true]);
    expect(press("PageUp")).toEqual([60, true]);
    expect(press("PageDown")).toEqual([0, true]);
    expect(press("End")).toEqual([99, true]);
    expect(press("Tab")).toEqual([99, false]);
    expect(press("Escape")).toEqual([null, false]);
  });

  it("Ziehen wählt einen Zeitraum, er bleibt nach dem Loslassen und Verlassen", async () => {
    const { send, state } = await mount();
    send("pointermove", 100);
    send("pointerdown", 100);
    send("pointermove", 130);
    expect(state()).toEqual(span(10, 13));
    send("pointermove", 50);
    expect(state()).toEqual(span(5, 10, 10));
    send("pointerup", 50);
    send("pointermove", 300);
    send("pointerleave");
    expect(state()).toEqual(span(5, 10, 10));
    // Neuer Zeitraum ersetzt den alten
    send("pointerdown", 700);
    send("pointermove", 800);
    send("pointerup", 800);
    expect(state()).toEqual(span(70, 80));
  });

  it("bis 4 px ist es ein Klick: hebt den Zeitraum auf und setzt den Punkt", async () => {
    const { send, state } = await mount();
    send("pointerdown", 100);
    send("pointermove", 200);
    send("pointerup", 200);
    send("pointerdown", 398);
    send("pointermove", 401);
    expect(state()).toEqual(span(10, 20));
    send("pointerup", 401);
    expect(state()).toEqual(point(40));
    // Hin und zurück zum selben Wert gezogen
    send("pointerdown", 500);
    send("pointermove", 600);
    send("pointermove", 505);
    send("pointerup", 505);
    expect(state()).toEqual(point(50));
  });

  it("pointercancel stellt den Stand vor dem Drücken wieder her", async () => {
    const { send, state } = await mount();
    send("pointerdown", 100);
    send("pointermove", 200);
    send("pointerup", 200);
    send("pointerdown", 500);
    send("pointermove", 600);
    send("pointercancel", 600);
    expect(state()).toEqual(span(10, 20));
    send("pointermove", 700);
    expect(state()).toEqual(span(10, 20));
  });

  it("nur die linke Taste und der erste Zeiger", async () => {
    const { send, state } = await mount();
    send("pointerdown", 100, { button: 2 });
    send("pointermove", 200);
    expect(state()).toEqual(point(20));
    send("pointerdown", 100);
    send("pointermove", 200);
    send("pointerdown", 900, { pointerId: 2, isPrimary: false });
    send("pointermove", 950, { pointerId: 2, isPrimary: false });
    send("pointerup", 950, { pointerId: 2, isPrimary: false });
    expect(state()).toEqual(span(10, 20));
  });

  it("Umschalt+Tasten wählen, Esc bricht auch das Ziehen ab", async () => {
    const { key, send, state } = await mount();
    key("Home");
    key("PageUp", { shiftKey: true });
    expect(state()).toEqual(span(0, 60));
    key("ArrowRight");
    expect(state()).toEqual(span(0, 60));
    key("Escape");
    expect(state()).toEqual(IDLE);
    send("pointerdown", 100);
    send("pointermove", 200);
    key("Escape");
    send("pointermove", 300);
    expect(state()).toEqual(point(30));
  });

  it("lässt Tastenkürzel des Browsers in Ruhe", async () => {
    const { key, state } = await mount();
    expect(key("ArrowLeft", { altKey: true }).defaultPrevented).toBe(false);
    expect(state()).toEqual(IDLE);
  });

  it("hört nach dem Aushängen auf und nach dem Einhängen wieder zu", async () => {
    const { el, send, state } = await mount();
    el.remove();
    send("pointermove", 100);
    expect(state()).toEqual(IDLE);
    document.body.append(el);
    send("pointermove", 100);
    expect(state()).toEqual(point(10));
  });
});

describe("RangePointerController: Finger", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  async function mountTouch() {
    const { send, target, ...rest } = await mount();
    const touch = (type: string, x: number, y = 0, init: PointerEventInit = {}) =>
      send(`pointer${type}`, x, { pointerType: "touch", clientY: y, ...init });
    /** Von `from` nach `to` gezogen, nach dem Halten */
    const holdAndDrag = (from: number, to: number) => {
      touch("down", from);
      vi.advanceTimersByTime(400);
      touch("move", to);
      touch("up", to);
    };
    /** Ereignis des Browsers neben den Zeigern; `true` = unterdrückt */
    const prevented = (type: string) =>
      !target.dispatchEvent(new Event(type, { cancelable: true, bubbles: true }));
    return { ...rest, target, send, touch, holdAndDrag, prevented };
  }

  it("Tippen setzt den Punkt, er bleibt nach dem Loslassen", async () => {
    const { touch, state } = await mountTouch();
    touch("down", 100);
    expect(state()).toEqual(IDLE);
    touch("move", 106, 5);
    touch("up", 106, 5);
    touch("leave", 106, 5);
    expect(state()).toEqual(point(10));
    vi.advanceTimersByTime(1000);
    expect(state()).toEqual(point(10));
  });

  it("Wischen: der Punkt folgt und bleibt stehen, auch nach langer Berührung", async () => {
    const { touch, state } = await mountTouch();
    touch("down", 100);
    touch("move", 109);
    vi.advanceTimersByTime(1000);
    touch("move", 300);
    expect(state()).toEqual(point(30));
    touch("up", 300);
    touch("leave", 300);
    expect(state()).toEqual(point(30));
  });

  it("Halten ab 400 ms, dann Ziehen wählt einen Zeitraum", async () => {
    const { touch, state } = await mountTouch();
    touch("down", 100);
    vi.advanceTimersByTime(399);
    expect(state()).toEqual(IDLE);
    vi.advanceTimersByTime(1);
    expect(state()).toEqual(point(10));
    touch("move", 200);
    touch("up", 200);
    expect(state()).toEqual(span(10, 20));
  });

  it("nach 399 ms bewegt ist es Wischen", async () => {
    const { touch, state } = await mountTouch();
    touch("down", 100);
    vi.advanceTimersByTime(399);
    touch("move", 200);
    vi.advanceTimersByTime(1000);
    touch("move", 300);
    expect(state()).toEqual(point(30));
  });

  it("Zeitraum: Wischen lässt ihn stehen, Ziehen ersetzt ihn, Tippen hebt ihn auf", async () => {
    const { touch, holdAndDrag, state } = await mountTouch();
    holdAndDrag(100, 200);
    touch("down", 500);
    touch("move", 600);
    touch("up", 600);
    expect(state()).toEqual(span(10, 20));
    holdAndDrag(700, 500);
    expect(state()).toEqual(span(50, 70, 70));
    touch("down", 300);
    touch("up", 300);
    expect(state()).toEqual(point(30));
  });

  it("senkrechtes Wischen (pointercancel) stellt den Stand vor der Berührung her", async () => {
    const { touch, holdAndDrag, state } = await mountTouch();
    touch("down", 100);
    touch("move", 100, 20);
    touch("cancel", 100, 20);
    expect(state()).toEqual(IDLE);
    holdAndDrag(100, 200);
    touch("down", 500);
    touch("cancel", 500);
    vi.advanceTimersByTime(1000);
    expect(state()).toEqual(span(10, 20));
  });

  it("ein zweiter Finger zählt nicht", async () => {
    const { touch, state } = await mountTouch();
    const second = { pointerId: 2, isPrimary: false };
    touch("down", 100);
    vi.advanceTimersByTime(400);
    touch("down", 900, 0, second);
    touch("move", 950, 0, second);
    touch("up", 950, 0, second);
    expect(state()).toEqual(point(10));
    touch("move", 200);
    expect(state()).toEqual(span(10, 20));
  });

  it("erst nach dem Halten scrollt die Seite nicht mehr; kein Menü während der Berührung", async () => {
    const { target, touch, prevented } = await mountTouch();
    expect(target.style.touchAction).toBe("pan-y");
    expect(prevented("contextmenu")).toBe(false);
    touch("down", 100);
    expect(prevented("touchmove")).toBe(false);
    vi.advanceTimersByTime(400);
    expect(prevented("touchmove")).toBe(true);
    expect(prevented("contextmenu")).toBe(true);
    touch("up", 100);
    expect(prevented("touchmove")).toBe(false);
  });

  it("Aushängen beendet das Halten", async () => {
    const { el, touch, state } = await mountTouch();
    touch("down", 100);
    el.remove();
    expect(vi.getTimerCount()).toBe(0);
    expect(state()).toEqual(IDLE);
  });
});
