// Wie viele Zeilen in „Favoriten & Aktiv“ passen: Am Desktop ist die Karte so hoch wie ihre Zeile im
// Raster (Energiefluss). Gemessen wird der Platz vom Anfang der Liste bis zum unteren Innenrand der
// Karte; daraus folgt die Zahl der Zeilen. Die Zeilen haben dafür eine feste Mindesthöhe, „Außerdem an“
// hat darunter immer seinen eigenen Platz.
import type { ReactiveController, ReactiveControllerHost } from "lit";

/** Mindesthöhe einer Gerätezeile in px (Modus-Knöpfe samt Innenabstand) */
export const ROW_HEIGHT = 52;
/** Höhe einer Gerätezeile bei Touch-Bedienung in px: Die Modus-Knöpfe sind dort größer */
const TOUCH_ROW_HEIGHT = 60;
/** Textzeile „Außerdem an“ in px */
export const OTHERS_HEIGHT = 28;
/** Textzeile über der Liste in px: Hinweis auf den Stern bzw. Fehler beim Schalten */
const TEXT_HEIGHT = 24;
/** Kopf, Innenabstände und Rahmen der Karte in px, mit etwas Reserve fürs Runden */
const CARD_CHROME = 76;
/** Geräte, die die Mindesthöhe am Desktop aufnimmt, dazu „Außerdem an“ */
const CARD_ROWS = 5;
/** Mindesthöhe der Karte am Desktop in px; die Zeile im Raster (auch der Energiefluss) wächst mit */
export const CARD_MIN_HEIGHT = CARD_CHROME + OTHERS_HEIGHT + CARD_ROWS * ROW_HEIGHT;
/** Zeilen, solange nichts gemessen ist (auch ohne Layout, etwa in Tests) */
const DEFAULT_ROWS = 5;
/** So viele Zeilen passen immer (Mindesthöhe der Karte) */
const MIN_ROWS = 3;
/** Telefon: Zeilen ohne Messung, die Karte wächst mit */
export const NARROW_ROWS = 4;

/** Höhe einer Zeile für die Bedienung dieses Geräts (Maus bzw. Touch) */
export function rowHeight(): number {
  return window.matchMedia("(pointer: coarse)").matches ? TOUCH_ROW_HEIGHT : ROW_HEIGHT;
}

/**
 * Zeilen für den gemessenen Platz; „Außerdem an“ ist immer eingeplant, `texts` = Textzeilen über der
 * Liste (Hinweis, Fehler)
 */
export function rowCapacity(
  available: number | undefined,
  texts: number,
  height: number = ROW_HEIGHT,
): number {
  if (available === undefined) return DEFAULT_ROWS;
  const free = available - OTHERS_HEIGHT - texts * TEXT_HEIGHT;
  return Math.max(MIN_ROWS, Math.floor(free / height));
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
