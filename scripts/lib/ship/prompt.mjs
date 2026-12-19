// Die eine Rückfrage von `npm run ship` vor allem, was nach außen geht
import { createInterface } from "node:readline/promises";

/** Fragt im Terminal und liefert die Antwort */
export async function askTerminal(question) {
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
  if (!isTTY)
    throw new Error("Ohne Terminal nur mit --yes (Veröffentlichen braucht eine Zustimmung)");
  const answer = await ask(`${question} [j/N] `);
  return /^(j|ja|y|yes)$/i.test(answer.trim());
}
