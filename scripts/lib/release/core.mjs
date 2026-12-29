// `npm run release -- core <patch|minor|major>`: Core-Release. Alles Lange läuft ohne den Nutzer (Prüfungen,
// Pakete, Vendor, `.deb` als Entwurf auf GitHub), dann Rückfrage und Passwort direkt nacheinander und ein
// kurzer Schluss: signieren, Push mit Tag, Entwurf freischalten, Push der Vendor-Repos (→ ADR-026)
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { PACKAGE_NAME, REPOSITORY_URL } from "@voltgate/sdk/internal";
import { signRelease } from "../release-sign.mjs";
import { CATALOG_WORKFLOW_URL } from "./catalog.mjs";
import { openList } from "./checklist.mjs";
import { coreContext, coreProblems, coreRepos } from "./core-checks.mjs";
import { coreSteps } from "./core-steps.mjs";
import { assertUploaded, CORE_REPO, ensureDraft, publishRelease } from "./draft.mjs";
import { ExecError } from "./exec.mjs";
import { releaseState } from "./gh.mjs";
import * as g from "./git.mjs";
import { assertUntouched } from "./guard.mjs";
import { stamp } from "./notes.mjs";
import { notify } from "./notify.mjs";
import { confirm } from "./prompt.mjs";
import { commitMessage } from "./release-text.mjs";
import { markPackageTests, packageTestsPassed } from "./run-state.mjs";
import { writeSbom } from "./sbom.mjs";
import { assertReady, npmRuns } from "./step.mjs";
import { formatDryRun, formatEarlier, formatSummary, resetHints } from "./summary.mjs";
import { updateVendor } from "./vendor.mjs";
import {
  packageFiles,
  packageShas,
  verifyReleaseContent,
  verifyReleaseSignature,
} from "./verify.mjs";
import { leftovers, setCoreVersion } from "./version.mjs";

const SIGN_ATTEMPTS = 3;
/** Exit-Code von `docker run`, wenn Ctrl-C den Container beendet */
const DOCKER_INTERRUPTED = 130;

/** Vorbedingungen und Ausgangslage der Repos (nach dem `fetch` der Vorbedingungen) */
function inspect(ctx, deps) {
  const problems = coreProblems(ctx, deps);
  ctx.repos = g.startState(deps.exec, coreRepos(ctx));
  const [core] = ctx.repos;
  // Der Release-Commit; bis er mit Tag existiert, kann `--continue` nicht ansetzen
  core.head = ctx.continue ? g.localTag(deps.exec, ctx.root, ctx.version) : null;
  return problems;
}

/** Version, Lock, SBOM und RELEASES.md; Wächter gegen übrige feste Versionen; Commit und Tag */
async function bumpAndTag(ctx, { exec, now }) {
  const [core] = ctx.repos;
  assertUntouched(exec, core, core.base);
  // Ein Paket dieser Version stammt von einem früheren, zurückgesetzten Versuch
  rmSync(ctx.releaseDir, { recursive: true, force: true });
  core.touched = true;
  await setCoreVersion(exec, ctx.root, ctx.current, ctx.version);
  writeSbom(exec, ctx.root, ctx.version);
  const releases = join(ctx.root, "RELEASES.md");
  const text = stamp(readFileSync(releases, "utf8"), ctx.version, new Date(now()), "de");
  writeFileSync(releases, text);
  const left = leftovers(exec, ctx.root, ctx.current);
  if (left.length)
    throw new Error(`alte Version ${ctx.current} steht noch in:\n${left.join("\n")}`);
  assertUntouched(exec, core, core.base);
  const head = g.commit(exec, ctx.root, commitMessage(ctx.version, ctx.notes), core.files);
  core.touched = false;
  g.tag(exec, ctx.root, ctx.version);
  core.head = head;
}

/**
 * Unsignierte Pakete aus genau dem Release-Commit. Kam während des Baus etwas dazu, ist das Paket
 * unbrauchbar und wird gelöscht, damit `--continue` es nicht übernimmt
 */
async function buildPackage(ctx, { exec, list }) {
  const [core] = ctx.repos;
  if (ctx.continue && contentValid(ctx)) return list.skip("package", "schon gebaut");
  assertUntouched(exec, core, core.head);
  const args = ["run", "package", "--", "--official", "--unsigned"];
  await exec.run("npm", args, { cwd: ctx.root, label: "npm run package" });
  try {
    assertUntouched(exec, core, core.head);
  } catch (err) {
    rmSync(ctx.releaseDir, { recursive: true, force: true });
    throw err;
  }
  verifyReleaseContent(ctx.releaseDir, ctx.version);
}

/** Erwarteter Fehler: Paket fehlt oder passt nicht, dann wird es neu gebaut */
function contentValid(ctx) {
  try {
    verifyReleaseContent(ctx.releaseDir, ctx.version);
    return true;
  } catch {
    return false;
  }
}

/**
 * Docker-Tests gegen genau diese Pakete, wenn sich packaging/ oder der Updater änderte und sie noch nicht
 * bestanden sind; `--package-tests` erzwingt den Lauf
 */
async function packageTests(ctx, { exec, list }) {
  const shas = packageShas(ctx.releaseDir);
  if (!ctx.packageTests && packageTestsPassed(ctx.stateDir, shas)) {
    return list.skip("package-tests", "schon bestanden");
  }
  await npmRuns(exec, ctx.root, ["test:package"]);
  markPackageTests(ctx.stateDir, shas);
}

/** Alles bis zur Rückfrage; nach außen geht nur der Entwurf mit den `.deb` */
async function prepare(ctx, deps) {
  const { exec, list } = deps;
  await list.step("build", () => npmRuns(exec, ctx.root, ["build"]));
  await list.step("lint", () => npmRuns(exec, ctx.root, ["lint"]));
  await list.step("unit-tests", () => npmRuns(exec, ctx.root, ["test"]));
  await list.step("e2e", () => npmRuns(exec, ctx.root, ["e2e:run"]));
  await list.step("version", () => bumpAndTag(ctx, deps));
  await list.step("package", () => buildPackage(ctx, deps));
  await list.step("package-tests", () => packageTests(ctx, deps));
  for (const repo of ctx.repos.slice(1)) {
    await list.step(repo.id, () => updateVendor(deps, repo, ctx.version));
  }
  await list.step("draft", () => ensureDraft(ctx, deps));
}

/** Was nach `j` passiert */
function summary(ctx) {
  const debs = packageFiles(ctx.releaseDir);
  const note = ctx.published ? "schon veröffentlicht" : "schon als Entwurf auf GitHub";
  const release = {
    title: `${PACKAGE_NAME} ${ctx.version} (latest)`,
    files: ["release.json", ...debs].map((name) => join(ctx.releaseDir, name)),
    fileNotes: Object.fromEntries(debs.map((name) => [name, note])),
    notes: ctx.notes,
  };
  const [, ...vendor] = ctx.repos;
  const pushes = vendor.map(({ dir }) => `${basename(dir)} main`);
  pushes.unshift(`${PACKAGE_NAME} main + Tag ${ctx.version}`);
  return formatSummary({ releases: [release], pushes, repos: ctx.repos });
}

/**
 * Blieb die Rückfrage lange offen, kann sich inzwischen etwas geändert haben: HEAD in allen Repos, die
 * Pakete (etwa durch ein anderes `npm run package`) und der Entwurf
 */
function assertUnchanged(ctx, deps) {
  for (const repo of ctx.repos) assertUntouched(deps.exec, repo, repo.head, { tree: false });
  verifyReleaseContent(ctx.releaseDir, ctx.version);
  assertUploaded(ctx, deps, packageFiles(ctx.releaseDir));
}

/**
 * Signiert release.json (Passwort im Terminal) und prüft gegen den offiziellen Schlüssel. Auch die
 * Passwortabfrage kann lange offen bleiben, deshalb danach dieselbe Prüfung noch einmal
 */
async function sign(ctx, deps) {
  assertUnchanged(ctx, deps);
  if (signatureValid(ctx, deps)) return deps.list.skip("sign", "schon signiert");
  await signWithRetry(ctx, deps);
  verifyReleaseSignature(ctx.releaseDir, deps.keys.release);
  assertUnchanged(ctx, deps);
}

/** Erwarteter Fehler: Signatur fehlt oder passt nicht, dann wird neu signiert */
function signatureValid(ctx, { keys }) {
  try {
    verifyReleaseSignature(ctx.releaseDir, keys.release);
    return true;
  } catch {
    return false;
  }
}

/** Bis zu drei Versuche bei falschem Passwort; Ctrl-C bricht sofort ab */
async function signWithRetry(ctx, { exec, env, log }) {
  const file = join(ctx.releaseDir, "release.json");
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await signRelease(file, env.VOLTGATE_RELEASE_KEY, `voltgate ${ctx.version}`, exec);
    } catch (err) {
      const failed = err instanceof ExecError && ![null, DOCKER_INTERRUPTED].includes(err.status);
      if (!failed || attempt === SIGN_ATTEMPTS) throw err;
      log(`Signieren gescheitert (Versuch ${attempt} von ${SIGN_ATTEMPTS}), noch einmal:`);
    }
  }
}

/** Nach der Signatur: genau die geprüften Commits pushen, dann den Entwurf freischalten */
async function publish(ctx, deps) {
  const { exec, list } = deps;
  const [core, ...vendor] = ctx.repos;
  await list.step("push", () => g.push(exec, core.dir, ctx.version, core.head));
  await list.step("release", () => publishRelease(ctx, deps, core.head));
  await list.step("vendor-push", () => {
    for (const { dir, head } of vendor) g.push(exec, dir, null, head);
  });
}

/** Aufruf mit den Optionen, die den Umfang des Laufs ändern */
function command(ctx, target) {
  const flags = [
    ctx.skipE2e && target !== "--continue" && "--skip-e2e",
    ctx.packageTests && "--package-tests",
    !ctx.vendor && "--no-vendor",
  ];
  return ["npm run release -- core", target, ...flags.filter(Boolean)].join(" ");
}

/** Befehl zum Löschen des Entwurfs, solange es einer ist */
function draftHints(ctx, { exec }) {
  const remove = `gh release delete ${ctx.version} --repo ${CORE_REPO} --yes`;
  try {
    return releaseState(exec, CORE_REPO, ctx.version)?.isDraft
      ? [`Entwurf löschen: ${remove}`]
      : [];
  } catch (err) {
    // Der eigentliche Fehler des Laufs folgt noch und darf hier nicht verloren gehen
    if (!(err instanceof ExecError)) throw err;
    return [`Stand des Entwurfs auf GitHub unbekannt (${err.message})`];
  }
}

/** Fortsetzen geht erst ab dem Release-Commit, vorher hilft nur ein neuer Start */
function hints(ctx, deps) {
  const reset = resetHints(deps.exec, ctx.repos);
  const resetLines = reset.length ? ["Zurücksetzen:", ...reset.map((hint) => `  ${hint}`)] : [];
  if (!ctx.repos[0].head) return [...resetLines, `Neu starten: ${command(ctx, ctx.level)}`];
  const resume = `Fortsetzen: ${command(ctx, "--continue")}`;
  return [resume, ...resetLines, ...draftHints(ctx, deps)];
}

/** Ablauf; liefert den Exit-Code */
export async function runCoreRelease(options, deps) {
  const ctx = coreContext(options, deps);
  const heading = `release core ${ctx.continue ? `${ctx.version} (--continue)` : `${ctx.current} → ${ctx.version}`}`;
  if (ctx.dryRun) return dryRun(ctx, deps, heading);
  const look = { heading, separator: "Rückfrage und Passwort", steps: coreSteps(ctx) };
  const run = openList(deps, { root: ctx.root, kind: "core", name: ctx.version, ...look });
  await run.list.step("preconditions", () => assertReady(inspect(ctx, run)));
  try {
    return await prepareAndPublish(ctx, run);
  } catch (err) {
    run.list.pause();
    run.log(hints(ctx, run).join("\n"));
    throw err;
  }
}

/** Der unbeaufsichtigte Teil; scheitert er, erfährt es der Nutzer sofort */
async function prepareUnattended(ctx, deps) {
  try {
    await prepare(ctx, deps);
  } catch (err) {
    await notify(deps, `${ctx.version} fehlgeschlagen: ${err.step ?? "Vorbereitung"}`);
    throw err;
  }
}

async function prepareAndPublish(ctx, deps) {
  const { list, log } = deps;
  await prepareUnattended(ctx, deps);
  list.pause();
  log(summary(ctx));
  if (!ctx.yes) await notify(deps, `${ctx.version} ist bereit: Rückfrage und Passwort`);
  if (!(await confirm("Veröffentlichen?", { ...deps, yes: ctx.yes }))) {
    log(["Nichts veröffentlicht.", ...hints(ctx, deps)].join("\n"));
    return 1;
  }
  await list.step("sign", () => sign(ctx, deps));
  list.resume("publish");
  await publish(ctx, deps);
  list.pause();
  log(published(ctx));
  return 0;
}

function published(ctx) {
  const url = `${REPOSITORY_URL}/releases/tag/${ctx.version}`;
  const lines = ["", `${PACKAGE_NAME} ${ctx.version} ist veröffentlicht: ${url}`];
  if (ctx.vendor) lines.push(`Offen: Freigabe des Katalogs unter ${CATALOG_WORKFLOW_URL}`);
  return lines.join("\n");
}

function dryRun(ctx, deps, heading) {
  const problems = inspect(ctx, deps);
  const tests = ctx.packageChanged ? "läuft" : `entfällt (unverändert seit ${ctx.previous})`;
  const details = ["Hinweise:", ctx.notes || "(leer)", `test:package: ${tests}`];
  details.push(...formatEarlier(ctx.repos));
  deps.log(formatDryRun(heading, problems, details));
  return problems.length ? 1 : 0;
}
