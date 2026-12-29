// Ausgabe der Checkliste: im Terminal an Ort und Stelle neu gezeichnet, sonst eine Zeile je Ereignis.
// Beide kennen `start`, `stop` (gibt das Terminal frei), `print` und `update` (Schritt geändert)
import { duration, renderChecklist, SYMBOL } from "./checklist-render.mjs";

const REDRAW_MS = 250;
const DEFAULT_COLUMNS = 80;

/** Zeichnet die Liste alle 250 ms neu; der Cursor bleibt sichtbar, damit ein Abbruch nichts hinterlässt */
class LiveScreen {
  #out;
  #state;
  #now;
  #drawn = [];
  #timer = null;

  constructor(out, state, now) {
    this.#out = out;
    this.#state = state;
    this.#now = now;
  }

  start() {
    clearInterval(this.#timer);
    this.#timer = setInterval(() => this.#draw(), REDRAW_MS);
    this.#timer.unref();
    this.#draw();
  }

  /** Zeichnet ein letztes Mal; danach steht der Cursor unter der Liste */
  stop() {
    if (this.#timer === null) return;
    this.#draw();
    clearInterval(this.#timer);
    this.#timer = null;
    this.#drawn = [];
  }

  /** Schreibt `text` dauerhaft über die Liste */
  print(text) {
    if (this.#drawn.length) this.#out.write(`\x1b[${this.#drawn.length}A\r\x1b[J`);
    this.#drawn = [];
    this.#out.write(`${text}\n`);
    this.update();
  }

  update() {
    if (this.#timer !== null) this.#draw();
  }

  #draw() {
    // Eine Spalte frei, sonst brechen manche Terminals die volle Zeile um
    const width = (this.#out.columns || DEFAULT_COLUMNS) - 1;
    const lines = renderChecklist(this.#state, { width, now: this.#now() });
    const up = this.#drawn.length ? `\x1b[${this.#drawn.length}A\r` : "";
    this.#out.write(`${up}${lines.map((line) => `\x1b[2K${line}\n`).join("")}\x1b[J`);
    this.#drawn = lines;
  }
}

/** Ohne Terminal (CI, Claude): einfache Zeilen ohne Steuerzeichen */
class PlainScreen {
  #out;
  #state;

  constructor(out, state) {
    this.#out = out;
    this.#state = state;
  }

  start() {
    if (this.#state.view) return;
    this.print(`${this.#state.heading} (${this.#state.items.length} Schritte)`);
    for (const item of this.#state.items) if (item.status === "skipped") this.update(item);
  }

  stop() {}

  print(text) {
    this.#out.write(`${text}\n`);
  }

  update(item) {
    const { items } = this.#state;
    const name = `[${items.indexOf(item) + 1}/${items.length}] ${item.label}`;
    if (item.status === "running") return this.print(`${name} …`);
    const suffix = item.status === "skipped" ? item.reason : duration(item.durationMs);
    this.print(`${SYMBOL[item.status]} ${name} ${suffix}`);
  }
}

/** Ist das Fenster niedriger als die Liste, scrollt sie, und das Neuzeichnen ginge daneben */
function fitsTerminal(out, state, now) {
  const width = out.columns || DEFAULT_COLUMNS;
  return Boolean(out.isTTY) && (out.rows || 0) > renderChecklist(state, { width, now }).length;
}

export function createScreen(out, state, now) {
  return fitsTerminal(out, state, now())
    ? new LiveScreen(out, state, now)
    : new PlainScreen(out, state);
}
