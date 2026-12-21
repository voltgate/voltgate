// Wie viele Zeilen in „Favoriten & Aktiv“ passen: Am Desktop ist die Karte so hoch wie ihre Zeile im
// Raster (Energiefluss). Gemessen wird der Platz vom Anfang der Liste bis zum unteren Innenrand der
// Karte; daraus folgt die Zahl der Zeilen. Die Zeilen haben dafür eine feste Mindesthöhe.
import type { ReactiveController, ReactiveControllerHost } from "lit";

/** Mindesthöhe einer Gerätezeile in px */
export const ROW_HEIGHT = 54;
/** Linie zwischen Favoriten und aktiven Geräten samt Abstand in px */
const DIVIDER_HEIGHT = 18;
/** Hinweis auf den Stern in px */
const HINT_HEIGHT = 24;
/** Kopf, Innenabstände und Rahmen der Karte in px, mit etwas Reserve fürs Runden */
const CARD_CHROME = 76;
/** Plätze, die die Mindesthöhe am Desktop aufnimmt: vier Geräte und „Außerdem an“ */
const CARD_ROWS = 5;
/** Mindesthöhe der Karte am Desktop in px; die Zeile im Raster (auch der Energiefluss) wächst mit */
export const CARD_MIN_HEIGHT = CARD_CHROME + DIVIDER_HEIGHT + CARD_ROWS * ROW_HEIGHT;
/** Zeilen, solange nichts gemessen ist (auch ohne Layout, etwa in Tests) */
const DEFAULT_ROWS = 5;
/** So viele Zeilen passen immer (Mindesthöhe der Karte) */
const MIN_ROWS = 3;
/** Telefon: Zeilen ohne Messung, die Karte wächst mit */
export const NARROW_ROWS = 4;

/** Zeilen für den gemessenen Platz; die Linie ist immer eingeplant, der Hinweis nur, wenn er steht */
export function rowCapacity(available: number | undefined, hint: boolean): number {
  if (available === undefined) return DEFAULT_ROWS;
  const free = available - DIVIDER_HEIGHT - (hint ? HINT_HEIGHT : 0);
  return Math.max(MIN_ROWS, Math.floor(free / ROW_HEIGHT));
}

/** Misst den Platz der Liste bei jeder Größenänderung der Karte und rendert neu, wenn er sich ändert */
export class RowFitController implements ReactiveController {
  /** Platz der Liste in px; undefined, solange nicht gemessen */
  available: number | undefined;
  private observer: ResizeObserver | undefined;

  constructor(
    private readonly host: ReactiveControllerHost & HTMLElement,
    private readonly list: () => Element | null,
  ) {
    host.addController(this);
  }

  hostConnected(): void {
    if (typeof ResizeObserver === "undefined") return;
    this.observer = new ResizeObserver(() => this.measure());
    this.observer.observe(this.host);
  }

  hostDisconnected(): void {
    this.observer?.disconnect();
    this.observer = undefined;
  }

  private measure(): void {
    const list = this.list();
    const card = list?.parentElement;
    if (!list || !card) return;
    const style = getComputedStyle(card);
    const inset = parseFloat(style.paddingBottom) + parseFloat(style.borderBottomWidth);
    const free = card.getBoundingClientRect().bottom - inset - list.getBoundingClientRect().top;
    const available = free > 0 ? Math.floor(free) : undefined;
    if (available === this.available) return;
    this.available = available;
    this.host.requestUpdate();
  }
}
