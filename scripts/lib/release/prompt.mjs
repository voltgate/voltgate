// Die eine Rückfrage von `npm run release` vor allem, was nach außen geht
import { createInterface } from "node:readline/promises";

export const NO_TERMINAL = "Ohne Terminal nur mit --yes (Veröffentlichen braucht eine Zustimmung)";

/** So lange wird gelesen, was schon im Puffer des Terminals steht */
const DISCARD_MS = 100;

/**
 * Verwirft Tasten aus dem unbeaufsichtigten Teil: Sonst gälte ein vorab getipptes `j` als Zustimmung zu
 * einer Zusammenfassung, die noch niemand gesehen hat. Raw-Modus, damit auch Zeilen ohne Enter ankommen
 */
export async function discardTyped(input) {
  if (!input.isTTY) return;
  input.setRawMode(true);
  input.resume();
  await new Promise((done) => setTimeout(done, DISCARD_MS));
  input.pause();
  input.setRawMode(false);
}

/** Fragt im Terminal und liefert die Antwort */
export async function askTerminal(question) {
  await discardTyped(process.stdin);
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return await rl.question(question);
  } finally {
    rl.close();
  }
}

/**
 * `true` nur bei `j`/`ja` (oder `--yes`). Ohne Terminal und ohne `--yes` Fehler, damit nie jemand
 * unbemerkt veröffentlicht
 */
export async function confirm(question, { yes, isTTY, ask }) {
  if (yes) return true;
  if (!isTTY) throw new Error(NO_TERMINAL);
  const answer = await ask(`${question} [j/N] `);
  return /^(j|ja|y|yes)$/i.test(answer.trim());
}
