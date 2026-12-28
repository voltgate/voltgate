// `npm run ship -- core <patch|minor|major>`: Core-Release mit Paket, GitHub-Release und Vendor
import { readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { GITHUB_OWNER, PACKAGE_NAME, releaseNotes } from "@voltgate/sdk/internal";
import { publishCatalog } from "./catalog.mjs";
import { createRelease, ghReady, releaseAssets, uploadAssets } from "./gh.mjs";
import * as g from "./git.mjs";
import { stamp, unreleased } from "./notes.mjs";
import { confirm } from "./prompt.mjs";
import { commitMessage, coreReleaseBody } from "./release-text.mjs";
import { SBOM_FILE, writeSbom } from "./sbom.mjs";
import { step, npmRuns } from "./step.mjs";
import { formatDryRun, formatEarlier, formatSummary, resetHints } from "./summary.mjs";
import { updateVendor, vendorRepos } from "./vendor.mjs";
import { releaseFiles, verifyLocalRelease, verifyPublishedRelease } from "./verify.mjs";
import { bump, leftovers, readVersion, setCoreVersion } from "./version.mjs";

export const CORE_REPO = `${GITHUB_OWNER}/${PACKAGE_NAME}`;
/** Änderungen hier lassen `npm run test:package` laufen */
const PACKAGE_PATHS = ["packaging", "packages/updater"];
const COMMIT_PATHS = ["package.json", "package-lock.json", "RELEASES.md", SBOM_FILE, "packages"];

/** Ausgangslage: alte und neue Version, Hinweise, voriger Tag, ob `test:package` nötig ist */
export function coreContext(options, deps) {
  const { root } = options;
  const current = readVersion(join(root, "package.json"));
  const version = options.continue ? current : bump(current, options.level);
  const previous = g.latestVersionTag(deps.exec, root, version);
  const markdown = readFileSync(join(root, "RELEASES.md"), "utf8");
  const notes = options.continue ? releaseNotes(markdown, version) : (unreleased(markdown) ?? "");
  const packageChanged = g.changedSince(deps.exec, root, previous, PACKAGE_PATHS);
  const releaseDir = join(root, "dist/releases", version);
  return { ...options, current, version, previous, notes, packageChanged, releaseDir };
}

/** Alle verletzten Vorbedingungen; leer = bereit */
export function coreProblems(ctx, deps) {
  const { exec, env } = deps;
  const problems = g.repoProblems(exec, ctx.root);
  problems.push(...(ctx.continue ? resumeProblems(ctx, deps) : freshProblems(ctx, deps)));
  if (!env.VOLTGATE_RELEASE_KEY)
    problems.push("VOLTGATE_RELEASE_KEY fehlt (Pfad zum Release-Schlüssel)");
  if (!exec.ok("docker", ["info"])) problems.push("Docker läuft nicht");
  if (!ghReady(exec)) problems.push("gh ist nicht angemeldet (gh auth login)");
  if (ctx.vendor) {
    for (const dir of [ctx.addonsDir, ctx.catalogDir]) problems.push(...g.repoProblems(exec, dir));
  }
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

/** Prüfungen vor jeder Änderung */
function runChecks(ctx, { exec, log }) {
  npmRuns(exec, ctx.root, ["build", "lint", "test", ...(ctx.skipE2e ? [] : ["e2e"])]);
  log(`✓ npm run build · lint · test${ctx.skipE2e ? "" : " · e2e"}`);
}

/** Version, Lock, SBOM und RELEASES.md; Wächter gegen übrige feste Versionen; Commit und Tag */
function bumpAndTag(ctx, deps) {
  const { exec, log } = deps;
  const files = setCoreVersion(exec, ctx.root, ctx.current, ctx.version);
  writeSbom(exec, ctx.root, ctx.version);
  const releases = join(ctx.root, "RELEASES.md");
  const date = new Date(deps.now());
  writeFileSync(releases, stamp(readFileSync(releases, "utf8"), ctx.version, date, "de"));
  const left = leftovers(exec, ctx.root, ctx.current);
  if (left.length)
    throw new Error(`alte Version ${ctx.current} steht noch in:\n${left.join("\n")}`);
  log(`✓ Version ${ctx.version} in ${files.length} package.json, Lock, SBOM, RELEASES.md`);
  g.commit(exec, ctx.root, commitMessage(ctx.version, ctx.notes), COMMIT_PATHS);
  g.tag(exec, ctx.root, ctx.version);
  log(`✓ Commit ${ctx.version} + Tag`);
}

/** `npm run package -- --official` (Passwortabfrage im Terminal); bei `--continue` nur, wenn nötig */
function buildPackage(ctx, deps) {
  const { exec, log, keys } = deps;
  if (ctx.continue && localReleaseValid(ctx, keys.release)) {
    return log(`– Paket ${ctx.version} schon gebaut und signiert`);
  }
  log("… npm run package -- --official");
  exec.run("npm", ["run", "package", "--", "--official"], { cwd: ctx.root });
  verifyLocalRelease(ctx.releaseDir, ctx.version, keys.release);
  log("✓ release.json signiert und geprüft");
}

/** Erwarteter Fehler: Paket fehlt oder passt nicht, dann wird es neu gebaut */
function localReleaseValid(ctx, publicKey) {
  try {
    verifyLocalRelease(ctx.releaseDir, ctx.version, publicKey);
    return true;
  } catch {
    return false;
  }
}

/** Docker-Tests gegen genau das signierte Paket, wenn sich packaging/ oder der Updater änderte */
function packageTests(ctx, { exec, log }) {
  if (!ctx.packageTests && !ctx.packageChanged) {
    return log(`– test:package (${PACKAGE_PATHS.join(", ")} unverändert seit ${ctx.previous})`);
  }
  exec.run("npm", ["run", "test:package"], { cwd: ctx.root });
  log("✓ npm run test:package");
}

const vendorDirs = (ctx) => ({ addonsDir: ctx.addonsDir, catalogDir: ctx.catalogDir });

/** Repos des Laufs mit den Betreffs der Commits, die `ship` dort anlegt */
function coreRepos(ctx) {
  const repos = [{ dir: ctx.root, own: [ctx.version], tag: ctx.version }];
  if (!ctx.vendor) return repos;
  const vendor = vendorRepos(vendorDirs(ctx), ctx.version).map(({ dir, title }) => ({
    dir,
    own: [title],
  }));
  return [...repos, ...vendor];
}

/** Alles bis zur Rückfrage; nichts davon verlässt den Rechner */
async function prepare(ctx, deps) {
  if (!ctx.continue) await step("Prüfungen", () => runChecks(ctx, deps));
  if (!ctx.continue) await step("Version", () => bumpAndTag(ctx, deps));
  await step("Paket", () => buildPackage(ctx, deps));
  await step("test:package", () => packageTests(ctx, deps));
  if (ctx.vendor) await step("Vendor", () => updateVendor(deps, vendorDirs(ctx), ctx.version, ctx));
}

/** Was nach `j` passiert */
function summary(ctx) {
  const files = releaseFiles(ctx.releaseDir).map((name) => join(ctx.releaseDir, name));
  const pushes = [`${PACKAGE_NAME} main + Tag ${ctx.version}`];
  if (ctx.vendor)
    pushes.push(`${basename(ctx.addonsDir)} main`, `${basename(ctx.catalogDir)} main`);
  const title = `${PACKAGE_NAME} ${ctx.version} (latest)`;
  const releases = [{ title, files, notes: ctx.notes }];
  return formatSummary({ releases, pushes, repos: ctx.repos });
}

/** GitHub-Release anlegen bzw. fehlende Dateien nachladen, dann Downloads vergleichen */
async function githubRelease(ctx, deps) {
  const { exec, keys, log } = deps;
  const files = releaseFiles(ctx.releaseDir).map((name) => join(ctx.releaseDir, name));
  const assets = releaseAssets(exec, CORE_REPO, ctx.version);
  if (assets === null) {
    const notes = coreReleaseBody(ctx.notes, ctx.version, keys.release);
    const target = g.head(exec, ctx.root);
    const release = { repo: CORE_REPO, tag: ctx.version, title: `${PACKAGE_NAME} ${ctx.version}` };
    createRelease(exec, { ...release, notes, files, latest: true, target, verifyTag: true });
  } else {
    const missing = files.filter((file) => !assets.includes(basename(file)));
    if (missing.length) uploadAssets(exec, CORE_REPO, ctx.version, missing);
  }
  await verifyPublishedRelease(deps, ctx.version, ctx.releaseDir);
  log(
    `✓ GitHub-Release ${ctx.version}, Downloads gleich (download/${ctx.version}, latest/download)`,
  );
}

/** Pushes, Release, Vendor und Katalog; jeder Schritt überspringt Erledigtes */
async function publish(ctx, deps) {
  await step("Push", () => g.push(deps.exec, ctx.root, ctx.version));
  deps.log(`✓ push ${PACKAGE_NAME} main, Tag ${ctx.version}`);
  await step(`GitHub-Release ${ctx.version}`, () => githubRelease(ctx, deps));
  if (!ctx.vendor) return;
  await step("Push Addons-Repo", () => g.push(deps.exec, ctx.addonsDir));
  deps.log(`✓ push ${basename(ctx.addonsDir)}`);
  await step("Katalog", () => publishCatalog(deps, ctx.catalogDir, { wait: ctx.wait }));
}

/** Repos und Befehle für Zurücksetzen bzw. Fortsetzen */
function hints(ctx, deps) {
  const reset = resetHints(deps.exec, ctx.repos);
  const lines = ["Fortsetzen: npm run ship -- core --continue"];
  return reset.length ? [...lines, "Zurücksetzen:", ...reset.map((h) => `  ${h}`)] : lines;
}

/** Ablauf; liefert den Exit-Code */
export async function shipCore(options, deps) {
  const ctx = coreContext(options, deps);
  const problems = coreProblems(ctx, deps);
  ctx.repos = g.startState(deps.exec, coreRepos(ctx));
  const heading = `ship core ${ctx.continue ? `${ctx.version} (--continue)` : `${ctx.current} → ${ctx.version}`}`;
  if (ctx.dryRun) return dryRun(ctx, deps, heading, problems);
  deps.log(heading);
  if (problems.length) throw new Error(`Vorbedingungen:\n${problems.join("\n")}`);
  deps.log(`✓ Vorbedingungen`);
  try {
    return await prepareAndPublish(ctx, deps);
  } catch (err) {
    deps.log(hints(ctx, deps).join("\n"));
    throw err;
  }
}

async function prepareAndPublish(ctx, deps) {
  await prepare(ctx, deps);
  deps.log(summary(ctx));
  if (!(await confirm("Veröffentlichen?", { ...deps, yes: ctx.yes }))) {
    deps.log(["Nichts veröffentlicht.", ...hints(ctx, deps)].join("\n"));
    return 1;
  }
  await publish(ctx, deps);
  return 0;
}

function dryRun(ctx, deps, heading, problems) {
  const tests = ctx.packageChanged ? "läuft" : `entfällt (unverändert seit ${ctx.previous})`;
  const details = ["Hinweise:", ctx.notes || "(leer)", `test:package: ${tests}`];
  details.push(...formatEarlier(ctx.repos));
  deps.log(formatDryRun(heading, problems, details));
  return problems.length ? 1 : 0;
}
