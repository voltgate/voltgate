// Logdatei je Schritt von `npm run release` und die Zeilen `::progress` der eigenen Reporter
import { appendFileSync, mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { stripVTControlCharacters } from "node:util";

const TAIL_LINES = 20;
const PROGRESS = /^::progress (\d+)\/(\d+)$/;

/** `::progress 98/206` → `{done: 98, total: 206}`, sonst `null` */
export function parseProgress(line) {
  const match = PROGRESS.exec(line.trim());
  return match && { done: Number(match[1]), total: Number(match[2]) };
}

/**
 * Schreibt je Schritt `<dir>/<id>.log` ohne Farben, bei jedem Lauf des Schritts neu. Eine Datei entsteht
 * erst mit der ersten Zeile; `tail` nennt sie (über `display`) mit den letzten 20 Zeilen des Schritts
 */
export function createStepLog(dir, display = (file) => file) {
  let file = null;
  let tail = [];
  return {
    open(id) {
      file = join(dir, `${id}.log`);
      tail = [];
      rmSync(file, { force: true });
      mkdirSync(dir, { recursive: true });
    },
    line(text) {
      if (!file) throw new Error("Ausgabe außerhalb eines Schritts");
      const plain = stripVTControlCharacters(text).trimEnd();
      appendFileSync(file, `${plain}\n`);
      tail = [...tail, plain].slice(-TAIL_LINES);
    },
    tail: () => ({ file: display(file), lines: tail }),
  };
}
