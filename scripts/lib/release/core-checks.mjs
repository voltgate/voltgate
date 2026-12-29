// Ausgangslage und Vorbedingungen von `npm run release -- core`
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { releaseNotes } from "@voltgate/sdk/internal";
import { isUnencrypted } from "../release-sign.mjs";
import { ghReady } from "./gh.mjs";
import * as g from "./git.mjs";
import { matchesPaths } from "./guard.mjs";
import { unreleased } from "./notes.mjs";
import { NO_TERMINAL } from "./prompt.mjs";
import { SBOM_FILE } from "./sbom.mjs";
import { VENDOR_PATHS, vendorRepos } from "./vendor.mjs";
import { bump, corePackageFiles, readVersion } from "./version.mjs";

/** Änderungen hier lassen `npm run test:package` laufen */
export const PACKAGE_PATHS = ["packaging", "packages/updater"];

/** Ausgangslage: alte und neue Version, Hinweise, voriger Tag, ob `test:package` nötig ist */
export function coreContext(options, deps) {
  const { root } = options;
  const current = readVersion(join(root, "package.json"));
  const version = options.continue ? current : bump(current, options.level);
  const previous = g.latestVersionTag(deps.exec, root, version);
  const markdown = readFileSync(join(root, "RELEASES.md"), "utf8");
  const notes = options.continue ? releaseNotes(markdown, version) : (unreleased(markdown) ?? "");
  // Der Release-Commit selbst ändert die Version des Updaters und zählt deshalb nicht
  const until = options.continue ? "HEAD~1" : "HEAD";
  const packageChanged = g.changedSince(deps.exec, root, previous, PACKAGE_PATHS, until);
  const releaseDir = join(root, "dist/releases", version);
  const stateDir = join(root, "dist/release", version);
  return { ...options, current, version, previous, notes, packageChanged, releaseDir, stateDir };
}

/** Alle verletzten Vorbedingungen; leer = bereit */
export function coreProblems(ctx, deps) {
  const { exec } = deps;
  const problems = g.repoProblems(exec, ctx.root);
  problems.push(...(ctx.continue ? resumeProblems(ctx, deps) : freshProblems(ctx, deps)));
  problems.push(...keyProblems(ctx, deps));
  if (!exec.ok("docker", ["info"])) problems.push("Docker läuft nicht");
  if (!ghReady(exec)) problems.push("gh ist nicht angemeldet (gh auth login)");
  if (!ctx.vendor) return problems;
  // Ein gescheiterter Vendor-Schritt hinterlässt genau diese Dateien; `--continue` wiederholt ihn
  const allowDirty = (file) => ctx.continue && matchesPaths(VENDOR_PATHS, file);
  for (const dir of [ctx.addonsDir, ctx.catalogDir])
    problems.push(...g.repoProblems(exec, dir, { allowDirty }));
  return problems;
}

function freshProblems(ctx, { exec }) {
  const problems = [];
  if (!ctx.notes) problems.push("RELEASES.md: „## Unveröffentlicht“ fehlt oder ist leer");
  if (g.localTag(exec, ctx.root, ctx.version) || g.remoteTag(exec, ctx.root, ctx.version)) {
    problems.push(`Tag ${ctx.version} gibt es schon`);
  }
  return problems;
}

function resumeProblems(ctx, { exec }) {
  const head = g.head(exec, ctx.root);
  const isRelease = g.subject(exec, ctx.root) === ctx.version;
  if (isRelease && g.localTag(exec, ctx.root, ctx.version) === head) return [];
  return [`--continue: HEAD ist kein Release-Commit ${ctx.version} mit Tag`];
}

/**
 * Schlüssel und Terminal, die erst nach der Rückfrage gebraucht werden: Fehlt etwas, soll das nicht erst
 * nach Minuten auffallen. `--dry-run` fragt nie und braucht kein Terminal
 */
function keyProblems(ctx, { env, isTTY }) {
  const path = env.VOLTGATE_RELEASE_KEY;
  const terminal = isTTY || ctx.dryRun;
  const problems = terminal || ctx.yes ? [] : [NO_TERMINAL];
  if (!path) return [...problems, "VOLTGATE_RELEASE_KEY fehlt (Pfad zum Release-Schlüssel)"];
  const keyText = readKey(path);
  if (keyText === null) return [...problems, `VOLTGATE_RELEASE_KEY: ${path} ist nicht lesbar`];
  if (!terminal && !isUnencrypted(keyText)) {
    problems.push("Ein Release-Schlüssel mit Passwort braucht ein Terminal");
  }
  return problems;
}

/** Erwarteter Fehler: Datei fehlt oder ist nicht lesbar (der Inhalt steht nie in einer Meldung) */
function readKey(path) {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return null;
  }
}

/** Dateien im Core-Repo, die der Release-Commit ändert */
function releaseCommitFiles(root) {
  const packages = corePackageFiles(root).map((file) => file.slice(root.length + 1));
  return [...packages, "package-lock.json", "RELEASES.md", SBOM_FILE];
}

/**
 * Repos des Laufs, das Core-Repo zuerst: Betreffs (`own`) und Dateien (`files`), die `release` dort anlegt
 * bzw. ändert. Bei `--continue` gehören geänderte Vendor-Dateien zum vorigen Versuch
 */
export function coreRepos(ctx) {
  const { root, version } = ctx;
  const core = { dir: root, own: [version], tag: version, files: releaseCommitFiles(root) };
  if (!ctx.vendor) return [core];
  const vendor = vendorRepos(ctx, version, ctx).map((repo) => ({
    ...repo,
    own: [repo.title],
    files: VENDOR_PATHS,
    touched: ctx.continue,
  }));
  return [core, ...vendor];
}
