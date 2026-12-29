// `npm run release -- addons <id>:<stufe> …`: Addon-Releases aus ../voltgate-addons bis zum geprüften Index
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { GITHUB_OWNER, PACKAGE_NAME, releaseNotes } from "@voltgate/sdk/internal";
import { parse } from "yaml";
import { awaitCatalog, pushCatalog } from "./catalog.mjs";
import { openList } from "./checklist.mjs";
import { createRelease, ghReady, releaseAssets, uploadAssets } from "./gh.mjs";
import * as g from "./git.mjs";
import { addonInfo, candidates, stamp } from "./notes.mjs";
import { confirm } from "./prompt.mjs";
import { commitMessage } from "./release-text.mjs";
import { assertReady, npmRuns } from "./step.mjs";
import { formatDryRun, formatEarlier, formatSummary, resetHints } from "./summary.mjs";
import { vendorProblems } from "./vendor.mjs";
import { verifyZip } from "./verify.mjs";
import { bump, parseAddonArgs, readVersion, setAddonVersion, updateLock } from "./version.mjs";

export const ADDONS_REPO = `${GITHUB_OWNER}/${PACKAGE_NAME}-addons`;

/** Ids der Addons in `<addonsDir>/addons` */
function knownAddons(addonsDir) {
  const root = join(addonsDir, "addons");
  return readdirSync(root, { withFileTypes: true })
    .filter(
      (entry) => entry.isDirectory() && existsSync(join(root, entry.name, "voltgate-addon.json")),
    )
    .map((entry) => entry.name);
}

/**
 * Je Addon alte und neue Version, Hinweise, Tag und ZIP. Bei `--continue` steht die neue Version schon
 * im Manifest, die Hinweise im Abschnitt der Version
 */
export function addonPlan(options) {
  const requested = parseAddonArgs(options.addons, knownAddons(options.addonsDir));
  return requested.map(({ id, level }) => {
    const info = addonInfo(join(options.addonsDir, "addons", id), id);
    const version = options.continue ? info.version : bump(info.version, level);
    const markdown = readFileSync(join(info.dir, "RELEASES.md"), "utf8");
    const notes = options.continue ? releaseNotes(markdown, version) : info.notes;
    const zip = join(options.addonsDir, "dist/addons", `${id}-${version}.zip`);
    return {
      id,
      dir: info.dir,
      current: info.version,
      version,
      notes,
      tag: `${id}-v${version}`,
      zip,
    };
  });
}

/** `lg-ess 2.2.0, tibber 2.1.1` */
const listOf = (plan) => plan.map((a) => `${a.id} ${a.version}`).join(", ");
const releaseTitle = (plan) => `chore(release): ${listOf(plan)}`;
const catalogTitle = (plan) => `feat: ${listOf(plan)}`;
const coreVersion = (root) => readVersion(join(root, "package.json"));

/** Alle verletzten Vorbedingungen; leer = bereit */
export function addonProblems(ctx, deps) {
  const { exec } = deps;
  const allowDirty = (file) => ctx.continue && /^addons\/[^/]+\.yaml$/.test(file);
  const problems = [
    ...g.repoProblems(exec, ctx.addonsDir),
    ...g.repoProblems(exec, ctx.catalogDir, { allowDirty }),
    ...vendorProblems(ctx, coreVersion(ctx.root)),
  ];
  if (!ghReady(exec)) problems.push("gh ist nicht angemeldet (gh auth login)");
  problems.push(...(ctx.continue ? resumeProblems(ctx, deps) : freshProblems(ctx, deps)));
  return problems;
}

function freshProblems(ctx, { exec }) {
  return ctx.plan.flatMap((addon) => [
    ...(addon.notes ? [] : [`${addon.id}: „## Unveröffentlicht“ fehlt oder ist leer`]),
    ...(g.localTag(exec, ctx.addonsDir, addon.tag) || g.remoteTag(exec, ctx.addonsDir, addon.tag)
      ? [`Tag ${addon.tag} gibt es schon`]
      : []),
  ]);
}

function resumeProblems(ctx, { exec }) {
  if (g.subject(exec, ctx.addonsDir) === releaseTitle(ctx.plan)) return [];
  return [`--continue: HEAD in ${ctx.addonsDir} ist nicht „${releaseTitle(ctx.plan)}“`];
}

/** Versionen, Lock und RELEASES.md je Addon */
async function bumpVersions(ctx, deps) {
  for (const addon of ctx.plan) {
    setAddonVersion(addon.dir, addon.current, addon.version);
    const file = join(addon.dir, "RELEASES.md");
    const date = new Date(deps.now());
    writeFileSync(file, stamp(readFileSync(file, "utf8"), addon.version, date, "iso"));
  }
  await updateLock(deps.exec, ctx.addonsDir);
}

/** ZIPs und Katalog-Einträge über `npm run pack` im Addons-Repo, dann Commit */
async function packAndCommit(ctx, { exec }) {
  const only = ctx.plan.map((a) => a.id).join(",");
  const args = ["run", "pack", "--", "--only", only, "--catalog", ctx.catalogDir];
  await exec.run("npm", args, { cwd: ctx.addonsDir, label: "npm run pack" });
  const missing = ctx.plan.filter((a) => !existsSync(a.zip)).map((a) => basename(a.zip));
  if (missing.length) throw new Error(`npm run pack baute nicht: ${missing.join(", ")}`);
  const body = ctx.plan.map((a) => `${a.id} ${a.version}:\n${a.notes}`).join("\n\n");
  g.commit(exec, ctx.addonsDir, commitMessage(releaseTitle(ctx.plan), body), [
    "addons",
    "package-lock.json",
  ]);
}

/** Schritte bis zur Rückfrage mit Startwerten für die Schätzung (bis eigene Dauern vorliegen) */
function prepareSteps(ctx) {
  const skip = ctx.continue && "--continue";
  const steps = [
    { id: "preconditions", label: "Vorbedingungen", estimateMs: 3_000 },
    { id: "versions", label: "Versionen, Lock", estimateMs: 3_000, skip },
    { id: "lint", label: "Lint", estimateMs: 9_000, skip },
    { id: "unit-tests", label: "Unit-Tests", estimateMs: 2_000, unit: "Dateien", skip },
    { id: "e2e", label: "E2E", estimateMs: 16_000, unit: "Tests" },
    { id: "zips", label: ctx.continue ? "ZIPs" : "ZIPs, Commit", estimateMs: 5_000 },
  ];
  steps[4].skip = skip || (ctx.skipE2e && "--skip-e2e");
  return steps.map((step) => ({ ...step, phase: "prepare" }));
}

/** Schritte nach `j` */
function publishSteps(ctx) {
  const steps = [
    { id: "push", label: `Push ${basename(ctx.addonsDir)}` },
    { id: "releases", label: "GitHub-Releases" },
    { id: "catalog-commit", label: "Katalog-Commit" },
    { id: "catalog-push", label: `Push ${basename(ctx.catalogDir)}` },
    { id: "index", label: "Freigabe, Index", skip: !ctx.wait && "--no-wait, später --continue" },
  ];
  return steps.map((step) => ({ ...step, phase: "publish" }));
}

/** Alles bis zur Rückfrage; bei `--continue` sind die meisten Schritte schon übersprungen */
async function prepare(ctx, deps) {
  const { exec, list } = deps;
  await list.step("versions", () => bumpVersions(ctx, deps));
  await list.step("lint", () => npmRuns(exec, ctx.addonsDir, ["lint"]));
  await list.step("unit-tests", () => npmRuns(exec, ctx.addonsDir, ["test"]));
  await list.step("e2e", () => npmRuns(exec, ctx.addonsDir, ["e2e"]));
  await list.step("zips", () => (ctx.continue ? assertZips : packAndCommit)(ctx, deps));
}

/** `--continue`: jede ZIP ohne GitHub-Release muss aus dem ersten Lauf noch da sein */
function assertZips(ctx, { exec }) {
  const lost = ctx.plan.filter(
    (a) => !existsSync(a.zip) && !releaseAssets(exec, ADDONS_REPO, a.tag),
  );
  if (lost.length) {
    throw new Error(`ZIP fehlt ohne Release: ${lost.map((a) => basename(a.zip)).join(", ")}`);
  }
}

/** Kanal des Katalog-Eintrags mit `version` (URL und sha256 schreibt `npm run pack`) */
export function catalogRelease(catalogDir, id, version) {
  const entry = parse(readFileSync(join(catalogDir, "addons", `${id}.yaml`), "utf8"));
  const release = Object.values(entry.channels ?? {}).find((c) => c.version === version);
  if (!release) throw new Error(`addons/${id}.yaml hat keine Version ${version}`);
  return release;
}

/** Release je Addon anlegen bzw. ZIP nachladen, dann Download gegen den Katalog prüfen */
async function githubReleases(ctx, deps) {
  const target = g.head(deps.exec, ctx.addonsDir);
  for (const addon of ctx.plan) {
    await addonRelease(deps.exec, addon, target);
    const { url, sha256 } = catalogRelease(ctx.catalogDir, addon.id, addon.version);
    await verifyZip(deps, url, sha256);
  }
}

/** Legt das Release an (Tag auf `target`) bzw. lädt die fehlende ZIP hoch */
async function addonRelease(exec, addon, target) {
  const assets = releaseAssets(exec, ADDONS_REPO, addon.tag);
  if (assets === null) {
    const title = `${addon.id} ${addon.version}`;
    const files = [addon.zip];
    const release = { repo: ADDONS_REPO, tag: addon.tag, title, notes: addon.notes, files };
    await createRelease(exec, { ...release, latest: false, target });
  } else if (!assets.includes(basename(addon.zip))) {
    await uploadAssets(exec, ADDONS_REPO, addon.tag, [addon.zip]);
  }
}

/** Katalog prüfen und committen (erst jetzt, `npm run check` lädt die ZIPs) */
async function commitCatalog(ctx, { exec, list }) {
  if (g.subject(exec, ctx.catalogDir) === catalogTitle(ctx.plan)) {
    return list.skip("catalog-commit", "schon committet");
  }
  await npmRuns(exec, ctx.catalogDir, ["test", "check"], { progress: false });
  g.commit(exec, ctx.catalogDir, commitMessage(catalogTitle(ctx.plan)), ["addons"]);
}

/** Nach `j`: Push, Releases, Katalog, Freigabe, Index */
async function publish(ctx, deps) {
  const { exec, list } = deps;
  await list.step("push", () => g.push(exec, ctx.addonsDir));
  await list.step("releases", () => githubReleases(ctx, deps));
  await list.step("catalog-commit", () => commitCatalog(ctx, deps));
  await list.step("catalog-push", () => pushCatalog(deps, ctx.catalogDir));
  const expect = ctx.plan.map((a) => ({ id: a.id, version: a.version, ...sha(ctx, a) }));
  await list.step("index", () => awaitCatalog(deps, ctx.catalogDir, expect));
}

const sha = (ctx, addon) => ({
  sha256: catalogRelease(ctx.catalogDir, addon.id, addon.version).sha256,
});

function summary(ctx) {
  const releases = ctx.plan.map((a) => ({
    title: `${a.id} ${a.version} (Tag ${a.tag}, --latest=false)`,
    files: [a.zip],
    notes: a.notes,
  }));
  const pushes = [
    `${basename(ctx.addonsDir)} main`,
    `${basename(ctx.catalogDir)} main (${catalogTitle(ctx.plan)})`,
  ];
  return formatSummary({ releases, pushes, repos: ctx.repos });
}

/** Repos des Laufs mit Betreffs und Dateien, die `release` dort ändert (vor dem Lauf sind sie sauber) */
function addonRepos(ctx) {
  const extra = [`rm -rf ${join(ctx.addonsDir, "dist/addons")}`];
  const addonFiles = ctx.plan.flatMap(({ id }) =>
    ["package.json", "voltgate-addon.json", "RELEASES.md"].map((name) => `addons/${id}/${name}`),
  );
  const entries = ctx.plan.map(({ id }) => `addons/${id}.yaml`);
  const [release, catalog] = [[releaseTitle(ctx.plan)], [catalogTitle(ctx.plan)]];
  const files = [...addonFiles, "package-lock.json"];
  return [
    { dir: ctx.addonsDir, own: release, files, touched: true, extra },
    { dir: ctx.catalogDir, own: catalog, files: entries, touched: true },
  ];
}

function hints(ctx, deps) {
  const reset = resetHints(deps.exec, ctx.repos);
  const lines = [`Fortsetzen: npm run release -- addons ${ctx.addons.join(" ")} --continue`];
  return reset.length ? [...lines, "Zurücksetzen:", ...reset.map((h) => `  ${h}`)] : lines;
}

/** Ohne Argumente: Addons mit Hinweisen; Exit-Code 1, damit nichts nach Erfolg aussieht */
function listCandidates(options, { log }) {
  const found = candidates(options.addonsDir);
  const lines = found.map((a) => `  ${a.id} ${a.version}: ${a.notes.split("\n").length} Zeile(n)`);
  log(["Addons mit „## Unveröffentlicht“:", ...(lines.length ? lines : ["  keine"])].join("\n"));
  log("Aufruf: npm run release -- addons <id>:<patch|minor|major> …");
  return 1;
}

/** Vorbedingungen und Ausgangslage der Repos (nach dem `fetch` der Vorbedingungen) */
function inspect(ctx, deps) {
  const problems = addonProblems(ctx, deps);
  ctx.repos = g.startState(deps.exec, addonRepos(ctx));
  return problems;
}

/** Checkliste des Laufs; Logs unter dem ersten Addon */
function openRun(ctx, deps, heading) {
  const [first] = ctx.plan;
  const name = `addons-${first.id}-${first.version}`;
  const steps = [...prepareSteps(ctx), ...publishSteps(ctx)];
  const look = { heading, separator: "Rückfrage", steps };
  return openList(deps, { root: ctx.root, kind: "addons", name, ...look });
}

/** Ablauf; liefert den Exit-Code */
export async function runAddonsRelease(options, deps) {
  if (options.addons.length === 0) return listCandidates(options, deps);
  const ctx = { ...options, plan: addonPlan(options) };
  const heading = `release addons ${ctx.plan.map((a) => `${a.id} ${a.current} → ${a.version}`).join(", ")}`;
  if (ctx.dryRun) return dryRun(ctx, deps, heading);
  const run = openRun(ctx, deps, heading);
  await run.list.step("preconditions", () => assertReady(inspect(ctx, run)));
  remindOthers(ctx, run);
  try {
    return await prepareAndPublish(ctx, run);
  } catch (err) {
    run.list.pause();
    run.log(hints(ctx, run).join("\n"));
    throw err;
  }
}

/** Addons mit Hinweisen, die nicht im Aufruf stehen, bleiben unveröffentlicht */
function remindOthers(ctx, { log }) {
  const ids = ctx.plan.map((a) => a.id);
  const others = candidates(ctx.addonsDir).filter((a) => !ids.includes(a.id));
  if (others.length)
    log(`Hinweis: auch ${others.map((a) => a.id).join(", ")} hat unveröffentlichte Hinweise`);
}

async function prepareAndPublish(ctx, deps) {
  await prepare(ctx, deps);
  deps.list.pause();
  deps.log(summary(ctx));
  if (!(await confirm("Veröffentlichen?", { ...deps, yes: ctx.yes }))) {
    deps.log(["Nichts veröffentlicht.", ...hints(ctx, deps)].join("\n"));
    return 1;
  }
  deps.list.resume("publish");
  await publish(ctx, deps);
  deps.list.pause();
  deps.log(`\nVeröffentlicht: ${listOf(ctx.plan)}`);
  return 0;
}

function dryRun(ctx, deps, heading) {
  const problems = inspect(ctx, deps);
  const details = ctx.plan.flatMap((a) => [`Hinweise ${a.id}:`, a.notes || "(leer)"]);
  details.push(...formatEarlier(ctx.repos));
  deps.log(formatDryRun(heading, problems, details));
  return problems.length ? 1 : 0;
}
