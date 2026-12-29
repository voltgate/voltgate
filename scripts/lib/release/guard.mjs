// Schutz für Arbeit, die während `npm run release` nebenher entsteht: fremde Dateien und Commits kommen weder
// ins Release noch in einen Vorschlag zum Zurücksetzen
import { BRANCH, changedFiles, git, head } from "./git.mjs";

/** Fremde Änderungen in einem Repo; nennt Dateien und Commits */
export class ForeignChangesError extends Error {
  /** @param {string} dir @param {string[]} details */
  constructor(dir, details) {
    super(`${dir} wurde während des Laufs geändert:${details.map((d) => `\n  ${d}`).join("")}`);
    this.dir = dir;
  }
}

/** Steht `file` in `paths`? Ein `/` am Ende steht für den ganzen Ordner */
export const matchesPaths = (paths, file) =>
  paths.some((path) => file === path || (path.endsWith("/") && file.startsWith(path)));

/** Gehört die geänderte Datei `release`? Nur solange `release` in diesem Repo arbeitet (`touched`) */
const isOwn = (repo) => (file) => Boolean(repo.touched) && matchesPaths(repo.files, file);

/** Geänderte Dateien, die nicht von `release` stammen */
export const foreignFiles = (exec, repo) =>
  changedFiles(exec, repo.dir).filter((file) => !isOwn(repo)(file));

const commitsSince = (exec, dir, base) => {
  const out = git(exec, dir, ["log", "--format=%h %s", `${base}..HEAD`, `^origin/${BRANCH}`]);
  return out ? out.split("\n") : [];
};

/** Lokale Commits nach dem Ausgangs-Commit, getrennt in eigene von `release` (Betreff in `own`) und fremde */
export function localCommits(exec, repo) {
  const commits = commitsSince(exec, repo.dir, repo.base);
  const own = commits.filter((line) => repo.own.includes(line.slice(line.indexOf(" ") + 1)));
  return { own, foreign: commits.filter((line) => !own.includes(line)) };
}

/**
 * Bricht ab, wenn `repo` nicht auf `main` mit HEAD `expected` steht oder fremde Änderungen im Arbeitsbaum
 * hat; mit `tree: false` zählt nur HEAD
 * @param {{dir: string, files: string[], touched?: boolean}} repo
 */
export function assertUntouched(exec, repo, expected, { tree = true } = {}) {
  const details = tree ? foreignFiles(exec, repo) : [];
  const branch = git(exec, repo.dir, ["rev-parse", "--abbrev-ref", "HEAD"]);
  if (branch !== BRANCH) details.push(`Branch ${branch} statt ${BRANCH}`);
  const found = head(exec, repo.dir);
  if (found !== expected) {
    const commits = git(exec, repo.dir, ["log", "--format=%h %s", `${expected}..HEAD`]);
    details.push(...(commits ? commits.split("\n") : [`HEAD ${found} statt ${expected}`]));
  }
  if (details.length) throw new ForeignChangesError(repo.dir, details);
}
