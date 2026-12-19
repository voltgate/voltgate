// Ausgaben von `npm run ship`: Zusammenfassung vor der Rückfrage, Bericht von `--dry-run`, Hinweise
import { existsSync, statSync } from "node:fs";
import { basename } from "node:path";
import { changedFiles, git, localTag, remoteTag } from "./git.mjs";

const indent = (text, prefix) =>
  text
    .split("\n")
    .map((line) => (line ? `${prefix}${line}` : line))
    .join("\n");

const megabytes = (file) =>
  existsSync(file) ? `${(statSync(file).size / 1024 / 1024).toFixed(1)} MB` : "fehlt";

/**
 * Was veröffentlicht wird: je Release Titel, Dateien mit Größe und Hinweise, dann die Pushes
 * @param {{releases: {title: string, files: string[], notes: string}[], pushes: string[]}} plan
 */
export function formatSummary({ releases, pushes }) {
  const lines = ["", "Veröffentlichen:"];
  for (const release of releases) {
    lines.push(`  ${release.title}`);
    for (const file of release.files)
      lines.push(`    ${basename(file).padEnd(32)} ${megabytes(file)}`);
    lines.push("    Hinweise:", indent(release.notes, "      "));
  }
  lines.push(`  push: ${pushes.join(", ")}`);
  return lines.join("\n");
}

/** Bericht von `--dry-run`: Kopf, Vorbedingungen, Einzelheiten */
export function formatDryRun(heading, problems, details) {
  const checks = problems.length ? problems.map((p) => `✗ ${p}`) : ["✓ Vorbedingungen erfüllt"];
  return [heading, ...checks, ...details].join("\n");
}

/**
 * Befehle, um ein Repo auf `origin/main` zurückzusetzen (eigene Commits, Änderungen, lokaler Tag);
 * `ship` führt sie nie selbst aus
 */
export function resetHints(exec, repos) {
  return repos.flatMap(({ dir, tag, extra = [] }) => {
    const ahead = git(exec, dir, ["rev-list", "--count", "origin/main..HEAD"]) !== "0";
    const dirty = changedFiles(exec, dir).length > 0;
    const hints = ahead || dirty ? [`git -C ${dir} reset --hard origin/main`, ...extra] : [];
    if (tag && localTag(exec, dir, tag) && !remoteTag(exec, dir, tag)) {
      hints.push(`git -C ${dir} tag -d ${tag}`);
    }
    return hints;
  });
}
