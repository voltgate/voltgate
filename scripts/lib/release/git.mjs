// git für `npm run release`: Zustand der Repos prüfen, Release-Commits, Tags und Push
import { ExecError } from "./exec.mjs";

export const BRANCH = "main";
const VERSION_TAG = /^\d+\.\d+\.\d+$/;

/** @param {{capture: Function}} exec @param {string} dir @param {string[]} args */
export const git = (exec, dir, args) => exec.capture("git", args, { cwd: dir });

/**
 * Probleme eines Repos vor dem Release (leer = bereit): Branch `main`, sauberer Arbeitsbaum, nicht
 * hinter `origin/main` (auch nicht verzweigt). Eigene, noch nicht gepushte Commits sind erlaubt; sie
 * gehen mit dem Push nach `j` mit (siehe `startState`). `allowDirty(path)` erlaubt einzelne geänderte
 * Dateien
 */
export function repoProblems(exec, dir, { allowDirty = () => false } = {}) {
  const branch = git(exec, dir, ["rev-parse", "--abbrev-ref", "HEAD"]);
  if (branch !== BRANCH) return [`${dir}: Branch ${branch} statt ${BRANCH}`];
  const dirty = changedFiles(exec, dir).filter((file) => !allowDirty(file));
  const problems = dirty.length ? [`${dir}: nicht committet: ${dirty.join(", ")}`] : [];
  git(exec, dir, ["fetch", "--quiet", "origin", BRANCH]);
  const { behind } = aheadBehind(exec, dir);
  if (behind > 0) problems.push(`${dir}: ${behind} Commit(s) hinter origin/${BRANCH}`);
  return problems;
}

/**
 * Ausgangs-Commit eines Repos vor `release`: HEAD, bzw. der Commit davor, wenn HEAD schon ein Commit von
 * `release` ist (Betreff in `own`, etwa bei `--continue`)
 */
export function startCommit(exec, dir, own) {
  const ref = own.includes(subject(exec, dir)) ? "HEAD~1" : "HEAD";
  return git(exec, dir, ["rev-parse", ref]);
}

/** Noch nicht gepushte Commits bis `base` als „<kurz> <Betreff>“, älteste zuerst */
export function earlierCommits(exec, dir, base) {
  const out = git(exec, dir, ["log", "--reverse", "--format=%h %s", `origin/${BRANCH}..${base}`]);
  return out ? out.split("\n") : [];
}

/**
 * Ausgangslage je Repo (nach `repoProblems`, also nach dem `fetch`): Ausgangs-Commit `base` für die
 * Hinweise zum Zurücksetzen und die früheren Commits `earlier`, die mit dem Push mitgehen
 * @template {{dir: string, own: string[]}} R @param {R[]} repos
 */
export function startState(exec, repos) {
  return repos.map((repo) => {
    const base = startCommit(exec, repo.dir, repo.own);
    return { ...repo, base, earlier: earlierCommits(exec, repo.dir, base) };
  });
}

/**
 * Geänderte und neue Dateien laut `git status --porcelain`; der Status (`M`, ` M`, `??`, …) wird per
 * Muster entfernt, weil `capture` das führende Leerzeichen der ersten Zeile abschneidet
 */
export function changedFiles(exec, dir) {
  const out = git(exec, dir, ["status", "--porcelain", "--untracked-files=all"]);
  return out ? out.split("\n").map((line) => line.replace(/^[ MADRCTU?!]{1,2} /, "")) : [];
}

/** Commits hinter und vor `origin/main` (Stand des letzten `fetch`) */
export function aheadBehind(exec, dir) {
  const out = git(exec, dir, ["rev-list", "--left-right", "--count", `origin/${BRANCH}...HEAD`]);
  const [behind, ahead] = out.split(/\s+/).map(Number);
  return { behind, ahead };
}

/** Höchster Tag `X.Y.Z` (ohne `v`), der nicht `exclude` ist; `null` ohne Tag */
export function latestVersionTag(exec, dir, exclude) {
  const tags = git(exec, dir, ["tag", "--list"]).split("\n");
  const versions = tags.filter((tag) => VERSION_TAG.test(tag) && tag !== exclude);
  const key = (tag) => tag.split(".").map(Number);
  const cmp = (a, b) => key(a).reduce((r, n, i) => r || n - key(b)[i], 0);
  return versions.sort(cmp).at(-1) ?? null;
}

/** Hat sich von `tag` bis `until` unter `paths` etwas geändert? Ohne Tag gilt alles als geändert */
export function changedSince(exec, dir, tag, paths, until = "HEAD") {
  if (!tag) return true;
  return git(exec, dir, ["diff", "--name-only", `${tag}..${until}`, "--", ...paths]) !== "";
}

/** `git add -A -- paths`, dann Commit mit `Signed-off-by` (Nachricht über stdin) */
export function commit(exec, dir, message, paths) {
  git(exec, dir, ["add", "-A", "--", ...paths]);
  exec.capture("git", ["commit", "-s", "-F", "-"], { cwd: dir, input: message });
  return head(exec, dir);
}

export const head = (exec, dir) => git(exec, dir, ["rev-parse", "HEAD"]);
export const subject = (exec, dir) => git(exec, dir, ["log", "-1", "--format=%s"]);

/** Annotierter Tag auf HEAD */
export function tag(exec, dir, name) {
  git(exec, dir, ["tag", "-a", name, "-m", name]);
}

/** Commit, auf den der lokale Tag zeigt; `null` ohne Tag */
export function localTag(exec, dir, name) {
  try {
    return git(exec, dir, ["rev-parse", "--verify", "--quiet", `refs/tags/${name}^{commit}`]);
  } catch (err) {
    if (err instanceof ExecError && err.status === 1) return null;
    throw err;
  }
}

/** Commit, auf den der Tag auf `origin` zeigt (bei annotierten Tags der Commit dahinter); sonst `null` */
export function remoteTag(exec, dir, name) {
  const out = git(exec, dir, ["ls-remote", "--tags", "origin", `refs/tags/${name}*`]);
  const lines = out ? out.split("\n").map((line) => line.split("\t")) : [];
  const peeled = lines.find(([, ref]) => ref === `refs/tags/${name}^{}`);
  const direct = lines.find(([, ref]) => ref === `refs/tags/${name}`);
  return (peeled ?? direct)?.[0] ?? null;
}

/** Ist HEAD schon in `origin/main` (Stand des letzten `fetch`)? */
export function isPushed(exec, dir) {
  return aheadBehind(exec, dir).ahead === 0;
}

/** Push von `commit` (Standard: `main`) nach `main` und optional einem Tag */
export function push(exec, dir, tagName, commit = BRANCH) {
  git(exec, dir, ["push", "--quiet", "origin", `${commit}:refs/heads/${BRANCH}`]);
  if (tagName) git(exec, dir, ["push", "--quiet", "origin", `refs/tags/${tagName}`]);
}

/** Zeitpunkt des HEAD-Commits (für „Index neuer als der Push“) */
export function commitTime(exec, dir) {
  return new Date(git(exec, dir, ["log", "-1", "--format=%cI"]));
}
