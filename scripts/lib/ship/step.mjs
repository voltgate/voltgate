// Schritte von `npm run ship`: Name im Fehler, damit die Meldung sagt, wo es abbrach

/** Fehler eines Schritts; `ship.mjs` gibt ihn als `ship fehlgeschlagen: <Schritt>: <Meldung>` aus */
export class StepError extends Error {
  /** @param {string} step @param {unknown} cause */
  constructor(step, cause) {
    super(`${step}: ${cause instanceof Error ? cause.message : String(cause)}`, { cause });
    this.step = step;
  }
}

/** Führt `fn` aus und ergänzt bei einem Fehler den Namen des Schritts */
export async function step(name, fn) {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof StepError) throw err;
    throw new StepError(name, err);
  }
}

/** Führt `npm run <script>` für jedes Skript in `dir` aus */
export function npmRuns(exec, dir, scripts) {
  for (const script of scripts) exec.run("npm", ["run", script], { cwd: dir });
}
