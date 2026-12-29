// Checkliste von `npm run release`: kennt alle Schritte des Laufs, führt sie aus und verteilt die Ausgaben
// der Kindprozesse (`sink`) auf Logdatei und Fortschritt
import { join, relative } from "node:path";
import { createScreen } from "./checklist-screen.mjs";
import { readDurations, saveDuration } from "./run-state.mjs";
import { StepError } from "./step.mjs";
import { createStepLog, parseProgress } from "./step-log.mjs";

const toItem = (step) => ({
  ...step,
  status: step.skip ? "skipped" : "open",
  reason: step.skip ?? null,
  progress: null,
  startedAt: null,
  durationMs: null,
});

/** Letzte Zeilen des gescheiterten Schritts und der Pfad seiner Logdatei */
function failureText({ file, lines }) {
  const indented = lines.map((line) => (line ? `    ${line}` : line));
  return ["", `  Letzte Zeilen (alles in ${file}):`, ...indented, ""].join("\n");
}

class Checklist {
  #state;
  #screen;
  #now;
  #log;
  #onDone;
  #current = null;
  /** Ziel für `exec.pipeTo`: `::progress` zählt nur bei Schritten mit `unit`, alles andere geht ins Log */
  sink = {
    line: (text) => {
      const progress = parseProgress(text);
      if (!progress) this.#log.line(text);
      else if (this.#current?.unit) this.#current.progress = progress;
    },
  };

  constructor({ heading, separator, steps, durations = {}, out, now, log, onDone = () => {} }) {
    const items = steps.map(toItem);
    this.#state = { heading, separator, durations, items, view: null, startedAt: now() };
    this.#now = now;
    this.#log = log;
    this.#onDone = onDone;
    this.#screen = createScreen(out, this.#state, now);
    this.#screen.start();
  }

  /** Führt `fn` als Schritt aus. Ein schon übersprungener Schritt entfällt; `fn` darf selbst `skip` rufen */
  async step(id, fn) {
    const item = this.#item(id);
    if (item.status === "skipped") return;
    this.#begin(item);
    try {
      await fn();
    } catch (err) {
      this.#fail(item, err);
    }
    if (item.status !== "running") return;
    this.#end(item, "done");
    this.#onDone(id, item.durationMs);
  }

  skip(id, reason) {
    this.#screen.update(Object.assign(this.#item(id), { status: "skipped", reason }));
  }

  /** Schreibt eine Zeile, ohne die Liste zu zerreißen (auch als `deps.log` der Schritte) */
  print = (text) => this.#screen.print(text);

  /** Gibt das Terminal frei (Rückfrage, Passwort, Ende); mehrfach erlaubt */
  pause() {
    this.#screen.stop();
  }

  /** Zeigt die Liste wieder, mit `view` nur die Schritte dieser Phase */
  resume(view = null) {
    this.#state.view = view;
    this.#screen.start();
  }

  #item(id) {
    const item = this.#state.items.find((candidate) => candidate.id === id);
    if (!item) throw new Error(`Schritt ${id} steht nicht in der Checkliste`);
    return item;
  }

  #begin(item) {
    this.#log.open(item.id);
    this.#current = Object.assign(item, { status: "running", startedAt: this.#now() });
    this.#screen.update(item);
  }

  #end(item, status) {
    Object.assign(item, { status, durationMs: this.#now() - item.startedAt });
    this.#screen.update(item);
  }

  #fail(item, err) {
    this.#end(item, "failed");
    this.#screen.stop();
    const tail = this.#log.tail();
    if (tail.lines.length) this.#screen.print(failureText(tail));
    throw err instanceof StepError ? err : new StepError(item.label, err);
  }
}

export const createChecklist = (options) => new Checklist(options);

/**
 * Checkliste eines Laufs mit Logs unter `dist/release/<name>/` und Dauern je Art des Laufs (`kind`). Liefert
 * die Abhängigkeiten der Schritte: `list`, und `log` schreibt über die Liste
 */
export function openList(deps, { root, kind, name, ...options }) {
  const stateDir = join(root, "dist/release");
  const list = createChecklist({
    ...options,
    durations: readDurations(stateDir, kind),
    out: deps.out,
    now: deps.now,
    log: createStepLog(join(stateDir, name), (file) => relative(root, file)),
    onDone: (id, ms) => saveDuration(stateDir, kind, id, ms),
  });
  deps.exec.pipeTo(list.sink);
  return { ...deps, list, log: list.print };
}
