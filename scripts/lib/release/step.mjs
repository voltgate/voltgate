// Fehler eines Schritts und die npm-Skripte, die `npm run release` ausführt
import { join } from "node:path";

const reporter = (name) => join(import.meta.dirname, "reporters", `${name}.mjs`);
const PLAYWRIGHT_ARGS = [`--reporter=list,${reporter("playwright")}`];
/** Zähler je Skript (`::progress`), neben der normalen Ausgabe; absolute Pfade gelten in jedem Repo */
const REPORTER_ARGS = {
  test: ["--reporter=default", `--reporter=${reporter("vitest")}`],
  e2e: PLAYWRIGHT_ARGS,
  "e2e:run": PLAYWRIGHT_ARGS,
};

/** Fehler eines Schritts; `release.mjs` gibt ihn als `release fehlgeschlagen: <Schritt>: <Meldung>` aus */
export class StepError extends Error {
  /** @param {string} step @param {unknown} cause */
  constructor(step, cause) {
    super(`${step}: ${cause instanceof Error ? cause.message : String(cause)}`, { cause });
    this.step = step;
  }
}

/** Bricht mit allen verletzten Vorbedingungen ab, eine je Zeile */
export function assertReady(problems) {
  if (problems.length) throw new Error(problems.map((problem) => `\n  ${problem}`).join(""));
}

/**
 * Führt `npm run <script>` für jedes Skript in `dir` aus. `progress: false` für Repos ohne Vitest und
 * Playwright (Katalog: `node --test` kennt die Reporter nicht)
 */
export async function npmRuns(exec, dir, scripts, { progress = true } = {}) {
  for (const script of scripts) {
    const extra = progress ? (REPORTER_ARGS[script] ?? []) : [];
    const args = ["run", script, ...(extra.length ? ["--", ...extra] : [])];
    await exec.run("npm", args, { cwd: dir, label: `npm run ${script}` });
  }
}
