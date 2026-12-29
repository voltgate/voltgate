// Ausgaben von `npm run release`: Zusammenfassung vor der Rückfrage, Bericht von `--dry-run`, Hinweise
import { existsSync, statSync } from "node:fs";
import { basename } from "node:path";
import { BRANCH, changedFiles, git, localTag, remoteTag } from "./git.mjs";
import { foreignFiles, localCommits } from "./guard.mjs";

const indent = (text, prefix) =>
  text
    .split("\n")
    .map((line) => (line ? `${prefix}${line}` : line))
    .join("\n");

function sizeOf(file) {
  if (!existsSync(file)) return "fehlt";
  const kilobytes = statSync(file).size / 1024;
  return kilobytes < 1024 ? `${kilobytes.toFixed(1)} KB` : `${(kilobytes / 1024).toFixed(1)} MB`;
}

/** Name und Größe, dahinter `(schon …)` aus `notes[<name>]` */
function fileLine(file, notes = {}) {
  const name = basename(file);
  const line = `    ${name.padEnd(32)} ${sizeOf(file)}`;
  return notes[name] ? `${line}   (${notes[name]})` : line;
}

/**
 * Was veröffentlicht wird: je Release Titel, Dateien mit Größe und Hinweise, dann die Pushes samt
 * früheren, noch nicht gepushten Commits der Repos (`repos` aus `startState`)
 * @param {{releases: {title: string, files: string[], notes: string,
 *   fileNotes?: Record<string, string>}[], pushes: string[],
 *   repos?: {dir: string, earlier: string[]}[]}} plan
 */
export function formatSummary({ releases, pushes, repos = [] }) {
  const lines = ["", "Veröffentlichen:"];
  for (const release of releases) {
    lines.push(`  ${release.title}`);
    lines.push(...release.files.map((file) => fileLine(file, release.fileNotes)));
    lines.push("    Hinweise:", indent(release.notes, "      "));
  }
  lines.push(`  push: ${pushes.join(", ")}`, ...formatEarlier(repos, "  "));
  return lines.join("\n");
}

/** Frühere, noch nicht gepushte Commits je Repo; leer, wenn es keine gibt */
export function formatEarlier(repos, prefix = "") {
  const pending = repos.filter((repo) => repo.earlier.length > 0);
  if (pending.length === 0) return [];
  const lines = [`${prefix}dazu frühere, noch nicht gepushte Commits:`];
  for (const repo of pending) {
    lines.push(`${prefix}  ${basename(repo.dir)}`);
    lines.push(...repo.earlier.map((commit) => `${prefix}    ${commit}`));
  }
  return lines;
}

/** Bericht von `--dry-run`: Kopf, Vorbedingungen, Einzelheiten */
export function formatDryRun(heading, problems, details) {
  const checks = problems.length ? problems.map((p) => `✗ ${p}`) : ["✓ Vorbedingungen erfüllt"];
  return [heading, ...checks, ...details].join("\n");
}

/**
 * Befehle, um ein Repo auf seinen Ausgangs-Commit `base` zurückzusetzen (Commits und Änderungen von
 * `release`, lokaler Tag); frühere eigene Commits bleiben. Entstanden während des Laufs fremde Änderungen
 * oder Commits, werden sie genannt statt `reset --hard`. `release` führt die Befehle nie selbst aus
 * @param {{dir: string, base: string, own: string[], files: string[], touched?: boolean, tag?: string,
 *   extra?: string[]}[]} repos
 */
export function resetHints(exec, repos) {
  return repos.flatMap((repo) => {
    const hints = [...resetRepo(exec, repo)];
    if (repo.tag && localTag(exec, repo.dir, repo.tag) && !remoteTag(exec, repo.dir, repo.tag)) {
      hints.push(`git -C ${repo.dir} tag -d ${repo.tag}`);
    }
    return hints;
  });
}

function resetRepo(exec, repo) {
  const { dir, base, extra = [] } = repo;
  const commits = localCommits(exec, repo);
  const files = foreignFiles(exec, repo);
  const ownFiles = changedFiles(exec, dir).length - files.length;
  if (commits.own.length === 0 && ownFiles === 0) return [];
  const foreign = [...files, ...commits.foreign];
  if (foreign.length === 0)
    return [`git -C ${dir} reset --hard ${target(exec, dir, base)}`, ...extra];
  return [`${dir}: von Hand, dort liegt eigene Arbeit: ${foreign.join(", ")}`];
}

/** `origin/main`, wenn der Ausgangs-Commit dort steht, sonst sein Kurzname */
function target(exec, dir, base) {
  const origin = git(exec, dir, ["rev-parse", `origin/${BRANCH}`]);
  return base === origin ? `origin/${BRANCH}` : git(exec, dir, ["rev-parse", "--short", base]);
}
