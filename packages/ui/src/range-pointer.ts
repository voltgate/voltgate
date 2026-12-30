// Bedienung eines Diagramms per Maus, Finger und Tastatur: Punkt ablesen und Zeitraum aufziehen. Die
// Regeln stehen in der reinen Funktion `reducePointer`, der Controller übersetzt Ereignisse eines
// Elements in Aktionen. Gezeichnet wird im Element, das ihn nutzt (`voltgate-chart`, eigene Diagramme
// einer View). Finger: Wischen liest ab, Halten und dann Ziehen wählt einen Zeitraum, senkrechtes
// Wischen scrollt die Seite.
import type { ReactiveController, ReactiveControllerHost } from "lit";

/** Auswahl als Index der Werte; beim Zeitraum ist `from` < `to` */
export type ChartSelection =
  { kind: "point"; index: number } | { kind: "range"; from: number; to: number };

export interface PointerState {
  active: number | null;
  /** Aufgezogener Zeitraum (Index, `from` < `to`) */
  range: { from: number; to: number } | null;
  /** Festes Ende beim Ziehen bzw. bei Umschalt+Pfeil */
  anchor: number | null;
}

export type PointerAction =
  | { type: "hover"; index: number }
  | { type: "leave" }
  /** Taste: um `by` Werte weiter; ±Infinity springt an den Rand. `extend`: mit Umschalt */
  | { type: "move"; by: number; extend?: boolean }
  /** Ziehen vom festen Ende `anchor` bis `index` */
  | { type: "drag"; anchor: number; index: number }
  | { type: "click"; index: number }
  | { type: "clear" };

/** Nichts gewählt */
export const IDLE: PointerState = { active: null, range: null, anchor: null };

/** Bild auf/ab springt um so viele Schritte */
const PAGE_STEPS = 12;

/** Weiter gezogen als so viele px ist ein Zeitraum, sonst ein Klick */
const DRAG_PX = 4;

/** Finger: so lange halten, dann wählt Ziehen einen Zeitraum */
const HOLD_MS = 400;

/** Finger: weiter bewegt als so viele px ist Wischen, kein Tippen oder Halten */
const SWIPE_PX = 8;

/** Was gerade gewählt ist: der Zeitraum, sonst der Punkt, sonst nichts */
export function selectionOf(state: PointerState): ChartSelection | null {
  if (state.range) return { kind: "range", ...state.range };
  return state.active === null ? null : { kind: "point", index: state.active };
}

/** Nächster Zustand; ohne Änderung derselbe, ohne Werte (`count` = 0) immer leer */
export function reducePointer(
  state: PointerState,
  action: PointerAction,
  count: number,
): PointerState {
  if (count <= 0) return IDLE;
  if (state.range && isPointAction(action)) return state;
  switch (action.type) {
    case "hover":
    case "click":
      return pointAt(state, clamp(action.index, count));
    case "move":
      if (action.extend) return extended(state, action.by, count);
      return pointAt(state, moved(state.active, action.by, count));
    case "drag":
      return spanOf(state, clamp(action.anchor, count), clamp(action.index, count));
    // Verlassen und Esc
    default:
      return IDLE;
  }
}

/** Bewegt nur den Punkt: ohne Wirkung, solange ein Zeitraum steht */
function isPointAction(action: PointerAction): boolean {
  return (
    action.type === "hover" || action.type === "leave" || (action.type === "move" && !action.extend)
  );
}

/** Nur ein Punkt an `index` */
function pointAt(state: PointerState, index: number): PointerState {
  return state.active === index && !state.range ? state : { ...IDLE, active: index };
}

/** Zeitraum zwischen dem festen Ende und `end`; beide gleich ist nur ein Punkt */
function spanOf(state: PointerState, anchor: number, end: number): PointerState {
  if (anchor === end) return pointAt(state, end);
  const range = { from: Math.min(anchor, end), to: Math.max(anchor, end) };
  const same = sameRange(state.range, range) && state.anchor === anchor;
  return same ? state : { active: null, range, anchor };
}

/** Umschalt+Taste: ab dem Punkt bzw. mit dem bewegten Ende; ohne Punkt erst einen setzen */
function extended(state: PointerState, by: number, count: number): PointerState {
  const { active, range } = state;
  if (!range) {
    if (active === null) return pointAt(state, moved(null, by, count));
    return spanOf(state, active, clamp(active + by, count));
  }
  const anchor = state.anchor ?? range.from;
  const end = anchor === range.from ? range.to : range.from;
  return spanOf(state, anchor, clamp(end + by, count));
}

type IndexRange = PointerState["range"];

export function sameRange(a: IndexRange, b: IndexRange): boolean {
  return a?.from === b?.from && a?.to === b?.to;
}

/** Ohne Punkt beginnt die Taste am Rand: nach rechts beim ersten Wert, nach links beim letzten */
function moved(from: number | null, by: number, count: number): number {
  if (from === null && Number.isFinite(by)) return by > 0 ? 0 : count - 1;
  return clamp((from ?? 0) + by, count);
}

function clamp(index: number, count: number): number {
  return Math.min(Math.max(index, 0), count - 1);
}

export interface RangePointerOptions {
  /** Element, das Zeiger und Tasten empfängt; `null`, solange es nicht gerendert ist */
  target: () => HTMLElement | null;
  /** Anzahl der Werte */
  count: () => number;
  /** Index des Werts an der Stelle (`clientX` des Ereignisses) */
  indexAt: (clientX: number) => number;
  /** Werte je Pfeiltaste (Standard 1) */
  step?: () => number;
  /** Nach jeder Änderung durch den Nutzer; der Host rendert ohnehin neu */
  onChange?: (state: PointerState, previous: PointerState) => void;
}

/** Gedrückter Zeiger; weitere Zeiger zählen bis zum Loslassen nicht */
interface Press {
  id: number;
  touch: boolean;
  x: number;
  y: number;
  index: number;
  /** Stand vor dem Drücken, falls der Browser abbricht */
  before: PointerState;
  /** `pending`: noch Klick bzw. Tippen; `swipe`: Punkt folgt dem Finger; `range`: Zeitraum */
  mode: "pending" | "swipe" | "range";
  /** Läuft beim Finger, bis Halten erreicht ist */
  timer: ReturnType<typeof setTimeout> | undefined;
}

export class RangePointerController implements ReactiveController {
  state: PointerState = IDLE;
  private element: HTMLElement | null = null;
  private listeners: AbortController | undefined;
  private press: Press | null = null;

  constructor(
    private readonly host: ReactiveControllerHost,
    private readonly options: RangePointerOptions,
  ) {
    host.addController(this);
  }

  /** Nach dem Wiedereinhängen; beim ersten Mal ist das Element noch nicht gerendert */
  hostConnected(): void {
    this.listen(this.options.target());
  }

  hostUpdated(): void {
    this.listen(this.options.target());
  }

  hostDisconnected(): void {
    this.listen(null);
  }

  /** Neue Zeitachse: Punkt auf seinen neuen Index setzen, ohne Entsprechung (`null`) entfällt er */
  remap(indexOf: (index: number) => number | null): void {
    if (this.state.active === null) return;
    this.state = { ...IDLE, active: indexOf(this.state.active) };
  }

  /** Auswahl aufheben, ohne sie zu melden, z. B. bei neuem Inhalt */
  reset(): void {
    this.release();
    this.state = IDLE;
  }

  /** Zeitraum von außen setzen; `null` hebt nur einen Zeitraum auf, ein Punkt bleibt */
  setRange(range: IndexRange): void {
    if (sameRange(range, this.state.range)) return;
    this.state = { ...IDLE, range };
  }

  private listen(element: HTMLElement | null): void {
    if (element === this.element) return;
    this.listeners?.abort();
    this.release();
    this.element = element;
    if (!element) return;
    this.listeners = new AbortController();
    const { signal } = this.listeners;
    element.addEventListener("pointerdown", this.onDown, { signal });
    element.addEventListener("pointermove", this.onMove, { signal });
    element.addEventListener("pointerup", this.onUp, { signal });
    element.addEventListener("pointercancel", this.onCancel, { signal });
    element.addEventListener("pointerleave", this.onLeave, { signal });
    element.addEventListener("keydown", this.onKey, { signal });
    element.addEventListener("touchmove", this.onTouchMove, { signal, passive: false });
    element.addEventListener("contextmenu", this.onContextMenu, { signal });
    Object.assign(element.style, SURFACE_STYLE);
  }

  private dispatch(action: PointerAction): void {
    this.apply(reducePointer(this.state, action, this.options.count()));
  }

  private apply(next: PointerState): void {
    const previous = this.state;
    if (next === previous) return;
    this.state = next;
    this.host.requestUpdate();
    this.options.onChange?.(next, previous);
  }

  /** Drücken beenden, auch die Wartezeit fürs Halten */
  private release(): void {
    clearTimeout(this.press?.timer);
    this.press = null;
  }

  private readonly onDown = (event: PointerEvent) => {
    if (event.button !== 0 || !event.isPrimary) return;
    this.release();
    const touch = event.pointerType === "touch";
    this.press = {
      ...{ id: event.pointerId, touch, x: event.clientX, y: event.clientY },
      ...{ index: this.options.indexAt(event.clientX), before: this.state, mode: "pending" },
      timer: touch ? setTimeout(this.onHold, HOLD_MS) : undefined,
    };
    // Auch außerhalb des Elements weiterziehen und das Loslassen mitbekommen
    this.element?.setPointerCapture?.(event.pointerId);
  };

  /** Lange genug gehalten: Punkt als Anfang zeigen, ab jetzt zieht der Finger einen Zeitraum auf */
  private readonly onHold = () => {
    if (!this.press) return;
    this.press.mode = "range";
    this.dispatch({ type: "click", index: this.press.index });
  };

  private readonly onMove = (event: PointerEvent) => {
    const index = this.options.indexAt(event.clientX);
    const press = this.press;
    if (!press) {
      if (event.pointerType !== "touch") this.dispatch({ type: "hover", index });
      return;
    }
    if (event.pointerId !== press.id) return;
    if (press.mode === "pending" && movedFar(press, event)) {
      clearTimeout(press.timer);
      press.mode = press.touch ? "swipe" : "range";
    }
    if (press.mode === "swipe") this.dispatch({ type: "hover", index });
    if (press.mode === "range") this.dispatch({ type: "drag", anchor: press.index, index });
  };

  /**
   * Ohne Zeitraum (nicht bzw. zum selben Wert zurück gezogen) ist es ein Klick; nach dem Wischen
   * bleibt der Punkt stehen
   */
  private readonly onUp = (event: PointerEvent) => {
    const press = this.press;
    if (event.pointerId !== press?.id) return;
    this.release();
    if (press.mode === "swipe" || (press.mode === "range" && this.state.range)) return;
    this.dispatch({ type: "click", index: this.options.indexAt(event.clientX) });
  };

  private readonly onCancel = (event: PointerEvent) => {
    const press = this.press;
    if (event.pointerId !== press?.id) return;
    this.release();
    this.apply(press.before);
  };

  /** Nach dem Halten zieht der Finger einen Zeitraum auf: Die Seite scrollt nicht mit */
  private readonly onTouchMove = (event: Event) => {
    if (this.press?.mode === "range" && event.cancelable) event.preventDefault();
  };

  /** Halten öffnet kein Menü des Browsers */
  private readonly onContextMenu = (event: Event) => {
    if (this.press?.touch) event.preventDefault();
  };

  private readonly onLeave = (event: PointerEvent) => {
    if (event.pointerType !== "touch") this.dispatch({ type: "leave" });
  };

  private readonly onKey = (event: KeyboardEvent) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === "Escape") {
      this.release();
      return this.dispatch({ type: "clear" });
    }
    const by = keyStep(event.key, this.options.step?.() ?? 1);
    if (by === undefined) return;
    event.preventDefault();
    this.dispatch({ type: "move", by, extend: event.shiftKey });
  };
}

/** Maus: waagrecht gezogen; Finger: in irgendeine Richtung bewegt */
function movedFar(press: Press, event: PointerEvent): boolean {
  const [dx, dy] = [event.clientX - press.x, event.clientY - press.y];
  return press.touch ? Math.hypot(dx, dy) > SWIPE_PX : Math.abs(dx) > DRAG_PX;
}

/** Senkrechtes Wischen scrollt die Seite; Ziehen und Halten markieren keinen Text */
const SURFACE_STYLE = {
  ...{ touchAction: "pan-y", userSelect: "none", webkitUserSelect: "none" },
  webkitTouchCallout: "none",
};

/** Weite einer Taste in Werten; `undefined` für alle anderen Tasten */
function keyStep(key: string, step: number): number | undefined {
  const steps: Record<string, number> = {
    ...{ ArrowRight: step, ArrowUp: step, ArrowLeft: -step, ArrowDown: -step },
    ...{ PageUp: PAGE_STEPS * step, PageDown: -PAGE_STEPS * step },
    ...{ Home: -Infinity, End: Infinity },
  };
  return steps[key];
}
