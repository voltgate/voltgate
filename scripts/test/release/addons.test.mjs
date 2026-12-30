import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { CATALOG_URL } from "@voltgate/sdk/internal";
import { afterEach, describe, expect, it } from "vitest";
import { parse, stringify } from "yaml";
import { runAddonsRelease } from "../../lib/release/addons.mjs";
import {
  cleanupRepos,
  commitAll,
  fail,
  fakeExec,
  fakeFetch,
  git,
  signedIndex,
  tempRepo,
  testDeps,
  writeFiles,
} from "./helpers.mjs";

afterEach(cleanupRepos);

const DOWNLOAD = "https://github.com/voltgate/voltgate-addons/releases/download";
const releases = (notes, version) =>
  `# Release-Hinweise\n\n## Unveröffentlicht\n\n${notes}\n\n## ${version} (2026-12-19)\n\n- alt\n`;

function addonFiles(id, version, notes) {
  return {
    [`addons/${id}/package.json`]: { name: `@voltgate/addon-${id}`, version },
    [`addons/${id}/voltgate-addon.json`]: { id, version },
    [`addons/${id}/RELEASES.md`]: releases(notes, version),
  };
}

function addonsRepo(tibberNotes) {
  const { dir } = tempRepo({
    ".gitignore": "node_modules/\ndist/\n",
    "package.json": { name: "voltgate-addons", workspaces: ["addons/*"] },
    "package-lock.json": { name: "voltgate-addons" },
    ...addonFiles("lg-ess", "2.1.0", "- Neu: Speicher"),
    ...addonFiles("tibber", "2.1.0", tibberNotes),
    ...addonFiles("shelly", "2.0.0", ""),
  });
  writeFiles(dir, { "node_modules/@voltgate/sdk/package.json": { version: "0.10.2" } });
  return dir;
}

function catalogRepo(vendor = "0.10.2") {
  const entry = (id) => ({
    id,
    channels: { stable: { version: "2.1.0", url: "u", sha256: "0".repeat(64) } },
  });
  const { dir } = tempRepo({
    ".gitignore": "node_modules/\n",
    "package.json": { name: "voltgate-catalog" },
    "package-lock.json": { name: "voltgate-catalog" },
    "addons/lg-ess.yaml": stringify(entry("lg-ess")),
    "addons/tibber.yaml": stringify(entry("tibber")),
  });
  writeFiles(dir, { "node_modules/@voltgate/sdk/package.json": { version: vendor } });
  return dir;
}

/** `npm run pack -- --only ids --catalog dir` wie releaseAddons: ZIP und Katalog-Eintrag */
function packRelease(addonsDir, ids, catalogDir) {
  for (const id of ids.split(",")) {
    const { version } = JSON.parse(
      readFileSync(join(addonsDir, "addons", id, "voltgate-addon.json"), "utf8"),
    );
    const zip = Buffer.from(`zip ${id} ${version}`);
    writeFiles(addonsDir, { [`dist/addons/${id}-${version}.zip`]: zip.toString() });
    const url = `${DOWNLOAD}/${id}-v${version}/${id}-${version}.zip`;
    const sha256 = createHash("sha256").update(zip).digest("hex");
    writeFiles(catalogDir, {
      [`addons/${id}.yaml`]: stringify({ id, channels: { stable: { version, url, sha256 } } }),
    });
  }
}

function npmHandler(state, addonsDir) {
  return (args, { cwd }) => {
    const cmd = args.join(" ");
    if (cmd.startsWith("run pack -- --only")) packRelease(addonsDir, args[4], args[6]);
    if (cmd === "run check" && state.failCheck) {
      state.failCheck = false;
      return fail("E101");
    }
    state.npm.push({ cmd, cwd });
    return "";
  };
}

function ghHandler(state) {
  return (args, opts) => {
    const cmd = args.slice(0, 2).join(" ");
    if (cmd === "auth status") return "";
    if (cmd === "release view") {
      const assets = state.releases[args[2]];
      return assets
        ? JSON.stringify({ isDraft: false, assets: assets.map((name) => ({ name })) })
        : fail("release not found");
    }
    if (cmd === "release create") {
      state.created.push({ args, notes: opts.input });
      state.releases[args[2]] = [args[3].split("/").at(-1)];
    }
    if (cmd === "run list") return JSON.stringify([{ databaseId: 3, url: "https://run/3" }]);
    return "";
  };
}

/** Downloads: ZIPs aus dist/addons; Index aus den YAML-Dateien des Katalogs, frisch signiert */
function fetchTable(addonsDir, catalogDir) {
  const zip = (id, version) => [
    `${DOWNLOAD}/${id}-v${version}/${id}-${version}.zip`,
    () => readFileSync(join(addonsDir, "dist/addons", `${id}-${version}.zip`)),
  ];
  let index;
  const entries = () =>
    ["lg-ess", "tibber"].map((id) =>
      parse(readFileSync(join(catalogDir, "addons", `${id}.yaml`), "utf8")),
    );
  return {
    ...Object.fromEntries([zip("lg-ess", "2.2.0"), zip("tibber", "2.1.1")]),
    [CATALOG_URL]: () =>
      (index = signedIndex({ generated: "2099-01-01T00:00:00Z", entries: entries() })).data,
    [`${CATALOG_URL}.minisig`]: () => index.sig,
  };
}

function setup({ tibberNotes = "- Neu: Preise", vendor, state: extra = {}, deps = {} } = {}) {
  const root = tempRepo({ "package.json": { name: "voltgate", version: "0.10.2" } }).dir;
  const addonsDir = addonsRepo(tibberNotes);
  const catalogDir = catalogRepo(vendor);
  const state = { npm: [], created: [], releases: {}, ...extra };
  const exec = fakeExec({ npm: npmHandler(state, addonsDir), gh: ghHandler(state) });
  const { fetch } = fakeFetch(fetchTable(addonsDir, catalogDir));
  const options = {
    root,
    addonsDir,
    catalogDir,
    addons: ["lg-ess:minor", "tibber:patch"],
    wait: true,
  };
  return { addonsDir, catalogDir, state, exec, options, deps: testDeps(exec, { fetch, ...deps }) };
}

const manifestVersion = (dir, id) =>
  JSON.parse(readFileSync(join(dir, "addons", id, "voltgate-addon.json"), "utf8")).version;

// Jeder Lauf startet Dutzende git-Prozesse; unter Volllast reichen 5 s nicht
describe("runAddonsRelease", { timeout: 30_000 }, () => {
  it("hebt an, packt, fragt und veröffentlicht Releases und Katalog", async () => {
    const { addonsDir, catalogDir, state, options, deps } = setup();
    expect(await runAddonsRelease(options, deps)).toBe(0);
    expect([manifestVersion(addonsDir, "lg-ess"), manifestVersion(addonsDir, "tibber")]).toEqual([
      "2.2.0",
      "2.1.1",
    ]);
    expect(readFileSync(join(addonsDir, "addons/lg-ess/RELEASES.md"), "utf8")).toContain(
      "## Unveröffentlicht\n\n## 2.2.0 (2026-12-20)\n\n- Neu: Speicher",
    );
    expect(git(addonsDir, "log", "-1", "--format=%s", "origin/main")).toBe(
      "chore(release): lg-ess 2.2.0, tibber 2.1.1",
    );
    expect(git(catalogDir, "log", "-1", "--format=%s", "origin/main")).toBe(
      "feat: lg-ess 2.2.0, tibber 2.1.1",
    );
    expect(state.created.map((c) => c.args[2])).toEqual(["lg-ess-v2.2.0", "tibber-v2.1.1"]);
    expect(state.created[0].args).toEqual(
      expect.arrayContaining([
        "--latest=false",
        "--target",
        git(addonsDir, "rev-parse", "HEAD"),
        "--title",
        "lg-ess 2.2.0",
      ]),
    );
    expect(state.created[0].args).not.toContain("--verify-tag");
    expect(state.created[0].notes).toBe("- Neu: Speicher");
    expect(state.npm.map((c) => c.cmd.replace(/ -- --reporter.*/, " +Zähler"))).toEqual([
      "install --package-lock-only --no-audit --no-fund",
      "run lint",
      "run test +Zähler",
      "run e2e +Zähler",
      "run pack -- --only lg-ess,tibber --catalog " + catalogDir,
      "run test",
      "run check",
    ]);
    expect(deps.logs).toContain("! Freigabe für signing nötig: https://run/3");
  });

  it("zeigt alle Schritte ohne Steuerzeichen und schreibt Logs unter dem ersten Addon", async () => {
    const { options, deps } = setup({ state: { failCheck: true } });
    await expect(runAddonsRelease(options, deps)).rejects.toThrow("Katalog-Commit: ");
    const out = deps.logs.join("\n");
    expect(out).toContain(
      "release addons lg-ess 2.1.0 → 2.2.0, tibber 2.1.0 → 2.1.1 (11 Schritte)",
    );
    expect(out).toContain("[4/11] Unit-Tests …\n✓ [4/11] Unit-Tests 0 s");
    expect(out).toContain("✗ [9/11] Katalog-Commit 0 s");
    expect(out).not.toContain("\x1b");
    expect(existsSync(join(options.root, "dist/release/addons-lg-ess-2.2.0"))).toBe(true);
    deps.logs.length = 0;
    expect(await runAddonsRelease({ ...options, continue: true, wait: false }, deps)).toBe(0);
    expect(deps.logs).toContain("– [3/11] Lint --continue");
    expect(deps.logs).toContain("– [11/11] Freigabe, Index --no-wait, später --continue");
  });

  it("listet ohne Argumente die Addons mit Hinweisen und endet mit 1", async () => {
    const { options, deps } = setup();
    expect(await runAddonsRelease({ ...options, addons: [] }, deps)).toBe(1);
    expect(deps.logs[0]).toBe(
      "Addons mit „## Unveröffentlicht“:\n  lg-ess 2.1.0: 1 Zeile(n)\n  tibber 2.1.0: 1 Zeile(n)",
    );
  });

  it("zeigt die Release-Hinweise weder vor der Rückfrage noch bei --dry-run", async () => {
    const { options, deps } = setup();
    await runAddonsRelease({ ...options, dryRun: true }, deps);
    deps.ask = async () => "n";
    await runAddonsRelease(options, deps);
    const out = deps.logs.join("\n");
    expect(out).toContain("lg-ess 2.2.0 (Tag lg-ess-v2.2.0, --latest=false)");
    expect(out).not.toContain("- Neu: Speicher");
  });

  it("erinnert an Addons mit Hinweisen, die nicht im Aufruf stehen", async () => {
    const { options, deps } = setup();
    expect(
      await runAddonsRelease({ ...options, addons: ["lg-ess:minor"], dryRun: true }, deps),
    ).toBe(0);
    const run = setup();
    run.deps.ask = async () => "n";
    await runAddonsRelease({ ...run.options, addons: ["lg-ess:minor"] }, run.deps);
    expect(run.deps.logs).toContain("Hinweis: auch tibber hat unveröffentlichte Hinweise");
  });

  it.each([
    ["veraltetem Vendor im Katalog", { vendor: "0.10.1" }, "Vendor 0.10.1 statt 0.10.2"],
    ["leerem Abschnitt", { tibberNotes: "" }, "tibber: „## Unveröffentlicht“ fehlt oder ist leer"],
  ])("bricht bei %s ab, bevor sich etwas ändert", async (_, input, message) => {
    const { addonsDir, state, options, deps } = setup(input);
    await expect(runAddonsRelease(options, deps)).rejects.toThrow(message);
    expect(git(addonsDir, "status", "--porcelain")).toBe("");
    expect(state.npm).toEqual([]);
  });

  it("bricht ab, wenn der Tag schon vergeben ist", async () => {
    const { addonsDir, options, deps } = setup();
    git(addonsDir, "tag", "lg-ess-v2.2.0");
    git(addonsDir, "push", "-q", "origin", "lg-ess-v2.2.0");
    git(addonsDir, "tag", "-d", "lg-ess-v2.2.0");
    await expect(runAddonsRelease(options, deps)).rejects.toThrow(
      "Tag lg-ess-v2.2.0 gibt es schon",
    );
  });

  it("setzt nach einem Fehler bei npm run check mit --continue fort", async () => {
    const { catalogDir, state, options, deps } = setup({ state: { failCheck: true } });
    await expect(runAddonsRelease(options, deps)).rejects.toThrow("Katalog-Commit: ");
    expect(git(catalogDir, "status", "--porcelain")).toContain("addons/lg-ess.yaml");
    expect(deps.logs.join("\n")).toContain(
      "npm run release -- addons lg-ess:minor tibber:patch --continue",
    );
    expect(await runAddonsRelease({ ...options, continue: true }, deps)).toBe(0);
    expect(state.created).toHaveLength(2);
    expect(git(catalogDir, "log", "-1", "--format=%s", "origin/main")).toBe(
      "feat: lg-ess 2.2.0, tibber 2.1.1",
    );
  });

  it("veröffentlicht nach „N“ nichts und nennt das Zurücksetzen beider Repos", async () => {
    const { addonsDir, catalogDir, state, options, deps } = setup({
      deps: { ask: async () => "n" },
    });
    expect(await runAddonsRelease(options, deps)).toBe(1);
    expect(state.created).toEqual([]);
    const out = deps.logs.join("\n");
    expect(out).toContain(`git -C ${addonsDir} reset --hard origin/main`);
    expect(out).toContain(`rm -rf ${join(addonsDir, "dist/addons")}`);
    expect(out).toContain(`git -C ${catalogDir} reset --hard origin/main`);
  });

  it("nimmt einen früheren Katalog-Commit mit; nach „N“ bleibt er beim Zurücksetzen", async () => {
    const run = setup({ deps: { ask: async () => "n" } });
    writeFiles(run.catalogDir, { "notes.txt": "x\n" });
    commitAll(run.catalogDir, "docs: früher");
    const base = git(run.catalogDir, "rev-parse", "--short", "HEAD");
    expect(await runAddonsRelease(run.options, run.deps)).toBe(1);
    const out = run.deps.logs.join("\n");
    expect(out).toContain(`    ${basename(run.catalogDir)}\n      ${base} docs: früher`);
    expect(out).toContain(`git -C ${run.catalogDir} reset --hard ${base}`);

    const ok = setup();
    writeFiles(ok.catalogDir, { "notes.txt": "x\n" });
    commitAll(ok.catalogDir, "docs: früher");
    expect(await runAddonsRelease(ok.options, ok.deps)).toBe(0);
    expect(git(ok.catalogDir, "log", "--format=%s", "origin/main", "-2")).toBe(
      "feat: lg-ess 2.2.0, tibber 2.1.1\ndocs: früher",
    );
  });
});
