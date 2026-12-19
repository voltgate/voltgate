// Ausgaben von `npm run ship`: Zusammenfassung vor der Rückfrage, Bericht von `--dry-run`, Hinweise
import { existsSync, statSync } from "node:fs";
import { basename } from "node:path";
import { BRANCH, changedFiles, git, localTag, remoteTag } from "./git.mjs";

const indent = (text, prefix) =>
  text
    .split("\n")
    .map((line) => (line ? `${prefix}${line}` : line))
    .join("\n");

const megabytes = (file) =>
  existsSync(file) ? `${(statSync(file).size / 1024 / 1024).toFixed(1)} MB` : "fehlt";

/**
 * Was veröffentlicht wird: je Release Titel, Dateien mit Größe und Hinweise, dann die Pushes samt
 * früheren, noch nicht gepushten Commits der Repos (`repos` aus `startState`)
 * @param {{releases: {title: string, files: string[], notes: string}[], pushes: string[],
 *   repos?: {dir: string, earlier: string[]}[]}} plan
 */
export function formatSummary({ releases, pushes, repos = [] }) {
  const lines = ["", "Veröffentlichen:"];
  for (const release of releases) {
    lines.push(`  ${release.title}`);
    for (const file of release.files)
      lines.push(`    ${basename(file).padEnd(32)} ${megabytes(file)}`);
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
 * `ship`, lokaler Tag); frühere eigene Commits bleiben. `ship` führt sie nie selbst aus
 * @param {{dir: string, base: string, tag?: string, extra?: string[]}[]} repos
 */
export function resetHints(exec, repos) {
  return repos.flatMap(({ dir, base, tag, extra = [] }) => {
    const unpushed = ["rev-list", "--count", "HEAD", `^${base}`, `^origin/${BRANCH}`];
    const own = git(exec, dir, unpushed) !== "0";
    const dirty = changedFiles(exec, dir).length > 0;
    const hints = own || dirty ? [`git -C ${dir} reset --hard ${target(exec, dir, base)}`] : [];
    if (hints.length) hints.push(...extra);
    if (tag && localTag(exec, dir, tag) && !remoteTag(exec, dir, tag)) {
      hints.push(`git -C ${dir} tag -d ${tag}`);
    }
    return hints;
  });
}

/** `origin/main`, wenn der Ausgangs-Commit dort steht, sonst sein Kurzname */
function target(exec, dir, base) {
  const origin = git(exec, dir, ["rev-parse", `origin/${BRANCH}`]);
  return base === origin ? `origin/${BRANCH}` : git(exec, dir, ["rev-parse", "--short", base]);
}
