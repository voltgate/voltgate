import { readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { CATALOG_URL, releaseNotes } from "@voltgate/sdk/internal";
import { afterEach, describe, expect, it } from "vitest";
import { shipCore } from "../../lib/ship/core.mjs";
import { keyId } from "../../lib/ship/release-text.mjs";
import {
  cleanupRepos,
  commitAll,
  fail,
  fakeExec,
  fakeFetch,
  git,
  RELEASE_PUB,
  signedIndex,
  tempRepo,
  testDeps,
  writeFiles,
  writeRelease,
} from "./helpers.mjs";

afterEach(cleanupRepos);

const BASE = "https://github.com/voltgate/voltgate/releases";
const NOTES = "- Neu: Pläne für den Speicher";
const RELEASES = (notes) =>
  `# Releases\n\n## Unveröffentlicht\n\n${notes}\n\n## 0.10.2 (19.12.2026)\n\n- alt\n`;

const sbomOf = (version) => ({ metadata: { component: { version } } });

/** Core-Repo mit Tag 0.10.2; `packagingChanged` ändert danach packaging/ */
function coreRepo({ notes = NOTES, packagingChanged = true }) {
  const repo = tempRepo({
    ".gitignore": "dist/\nnode_modules/\n",
    "package.json": { name: "voltgate", version: "0.10.2" },
    "package-lock.json": { name: "voltgate", version: "0.10.2" },
    "packages/sdk/package.json": { name: "@voltgate/sdk", version: "0.10.2" },
    "packages/cli/package.json": {
      name: "@voltgate/cli",
      version: "0.10.2",
      dependencies: { "@voltgate/sdk": "^0.10.2" },
    },
    "RELEASES.md": RELEASES(notes),
    "sbom.json": sbomOf("0.10.2"),
    "packaging/a.txt": "a\n",
  });
  git(repo.dir, "tag", "-a", "0.10.2", "-m", "0.10.2");
  git(repo.dir, "push", "-q", "origin", "0.10.2");
  if (packagingChanged) {
    writeFiles(repo.dir, { "packaging/a.txt": "b\n" });
    commitAll(repo.dir, "fix(packaging): x");
    git(repo.dir, "push", "-q", "origin", "main");
  }
  return repo.dir;
}

/** Addons- bzw. Katalog-Repo mit Vendor 0.10.2 */
function vendorRepo() {
  const { dir } = tempRepo({
    ".gitignore": "node_modules/\n",
    "package.json": {
      name: "x",
      dependencies: { "@voltgate/sdk": "file:vendor/voltgate-sdk.tgz" },
    },
    "package-lock.json": { name: "x" },
    "vendor/voltgate-sdk.tgz": "0.10.2\n",
  });
  writeFiles(dir, { "node_modules/@voltgate/sdk/package.json": { version: "0.10.2" } });
  return dir;
}

const coreVersion = (root) => JSON.parse(readFileSync(join(root, "package.json"), "utf8")).version;

/** npm wie im echten Repo: package baut ein signiertes Release, sdk:pack erneuert den Vendor */
function npmHandler(root) {
  return (args, { cwd }) => {
    if (args[0] === "sbom") return JSON.stringify(sbomOf(coreVersion(root)));
    if (args.join(" ") === "run package -- --official") {
      const version = coreVersion(root);
      const notes = releaseNotes(readFileSync(join(root, "RELEASES.md"), "utf8"), version);
      writeRelease(join(root, "dist/releases", version), version, notes);
    }
    if (args.join(" ") === "run sdk:pack") {
      const version = coreVersion(root);
      writeFiles(cwd, { "vendor/voltgate-sdk.tgz": `${version}\n` });
      writeFiles(cwd, { "node_modules/@voltgate/sdk/package.json": { version } });
    }
    return "";
  };
}

/** GitHub mit Zustand: Dateien des Releases, optional scheitert das Anlegen nach release.json */
function ghHandler(state) {
  return (args, opts) => {
    const cmd = args.slice(0, 2).join(" ");
    if (cmd === "auth status") return state.authed === false ? fail("not logged in") : "";
    if (cmd === "release view")
      return state.assets
        ? JSON.stringify({ assets: state.assets.map((name) => ({ name })) })
        : fail("release not found");
    if (cmd === "release create") return createRelease(state, args, opts);
    if (cmd === "release upload")
      state.assets.push(...args.slice(3, -2).map((f) => f.split("/").at(-1)));
    if (cmd === "run list") return JSON.stringify([{ databaseId: 1, url: "https://run/1" }]);
    return "";
  };
}

function createRelease(state, args, opts) {
  state.created = { args, notes: opts.input };
  if (state.failCreate) {
    state.assets = ["release.json"];
    state.failCreate = false;
    return fail("HTTP 502");
  }
  state.assets = args
    .slice(3)
    .filter((a) => a.startsWith("/"))
    .map((f) => f.split("/").at(-1));
  return "";
}

/** Downloads lesen die lokalen Dateien; der Index ist frisch signiert */
function fetchTable(root, version) {
  const local = (name) => () => readFileSync(join(root, "dist/releases", version, name));
  const names = [
    "release.json",
    "release.json.minisig",
    ...["arm64", "amd64"].map((a) => `voltgate_${version}_${a}.deb`),
  ];
  const index = signedIndex({ generated: "2099-01-01T00:00:00Z", entries: [] });
  return {
    ...Object.fromEntries(names.map((n) => [`${BASE}/download/${version}/${n}`, local(n)])),
    ...Object.fromEntries(names.slice(0, 2).map((n) => [`${BASE}/latest/download/${n}`, local(n)])),
    [CATALOG_URL]: index.data,
    [`${CATALOG_URL}.minisig`]: index.sig,
  };
}

function setup({ notes, packagingChanged, gh = {}, deps = {} } = {}) {
  const root = coreRepo({ notes, packagingChanged });
  const [addonsDir, catalogDir] = [vendorRepo(), vendorRepo()];
  const state = { assets: null, ...gh };
  const exec = fakeExec({ npm: npmHandler(root), gh: ghHandler(state), docker: () => "" });
  const { fetch } = fakeFetch(fetchTable(root, "0.10.3"));
  const options = { root, addonsDir, catalogDir, level: "patch", vendor: true, wait: true };
  return {
    root,
    addonsDir,
    catalogDir,
    state,
    exec,
    options,
    deps: testDeps(exec, { fetch, ...deps }),
  };
}

const npmCalls = (exec) => exec.calls.filter((c) => c.cmd === "npm").map((c) => c.args.join(" "));

describe("shipCore", () => {
  it("bereitet vor, fragt und veröffentlicht Core, Vendor und Katalog", async () => {
    const { root, addonsDir, catalogDir, state, exec, options, deps } = setup();
    expect(await shipCore(options, deps)).toBe(0);
    expect(git(root, "log", "-1", "--format=%B")).toMatch(
      /^0\.10\.3\n\n- Neu: Pläne für den Speicher\n\nSigned-off-by/,
    );
    expect(git(root, "ls-remote", "--tags", "origin", "refs/tags/0.10.3^{}")).toContain(
      git(root, "rev-parse", "HEAD"),
    );
    expect(readFileSync(join(root, "packages/cli/package.json"), "utf8")).toContain(
      '"@voltgate/sdk": "^0.10.3"',
    );
    expect(readFileSync(join(root, "RELEASES.md"), "utf8")).toMatch(
      /## Unveröffentlicht\n\n## 0\.10\.3 \(20\.12\.2026\)\n\n- Neu/,
    );
    expect(JSON.parse(git(root, "show", "HEAD:sbom.json"))).toEqual(sbomOf("0.10.3"));
    expect(git(root, "status", "--porcelain")).toBe("");
    const npm = npmCalls(exec);
    expect(npm.slice(0, 4)).toEqual(["run build", "run lint", "run test", "run e2e"]);
    expect(npm.indexOf("run test:package")).toBeGreaterThan(
      npm.indexOf("run package -- --official"),
    );
    expect(state.created.args).toEqual(
      expect.arrayContaining([
        "--target",
        git(root, "rev-parse", "HEAD"),
        "--verify-tag",
        "--latest=true",
      ]),
    );
    expect(state.created.notes).toContain(`signiert (\`${keyId(RELEASE_PUB)}\`)`);
    expect(git(addonsDir, "log", "-1", "--format=%s", "origin/main")).toBe(
      "build: SDK, CLI und UI 0.10.3",
    );
    expect(git(catalogDir, "log", "-1", "--format=%s", "origin/main")).toBe(
      "build: @voltgate/sdk 0.10.3",
    );
    expect(deps.logs).toContain("! Freigabe für signing nötig: https://run/1");
  });

  it("veröffentlicht nach „N“ nichts und nennt Zurücksetzen und Fortsetzen", async () => {
    const { root, state, options, deps } = setup({ deps: { ask: async () => "n" } });
    const before = git(root, "rev-parse", "origin/main");
    expect(await shipCore(options, deps)).toBe(1);
    expect(state.created).toBeUndefined();
    expect(git(root, "rev-parse", "origin/main")).toBe(before);
    const out = deps.logs.join("\n");
    expect(out).toContain(`git -C ${root} reset --hard origin/main`);
    expect(out).toContain(`git -C ${root} tag -d 0.10.3`);
    expect(out).toContain("npm run ship -- core --continue");
  });

  /** Je ein früherer, noch nicht gepushter Commit im Core- und im Addons-Repo */
  function withEarlier(input = {}) {
    const ctx = setup(input);
    writeFiles(ctx.root, { "docs/a.md": "a\n" });
    commitAll(ctx.root, "fix(shell): früher");
    writeFiles(ctx.addonsDir, { "a.txt": "a\n" });
    commitAll(ctx.addonsDir, "build: früher");
    const short = (dir) => git(dir, "rev-parse", "--short", "HEAD");
    return { ...ctx, bases: { root: short(ctx.root), addons: short(ctx.addonsDir) } };
  }

  it("nimmt frühere, noch nicht gepushte Commits mit und nennt sie vor der Rückfrage", async () => {
    const { root, addonsDir, options, deps, bases } = withEarlier();
    expect(await shipCore(options, deps)).toBe(0);
    const out = deps.logs.join("\n");
    expect(out).toContain(
      [
        "  dazu frühere, noch nicht gepushte Commits:",
        `    ${basename(root)}`,
        `      ${bases.root} fix(shell): früher`,
        `    ${basename(addonsDir)}`,
        `      ${bases.addons} build: früher`,
      ].join("\n"),
    );
    expect(git(root, "log", "--format=%s", "origin/main", "-2")).toBe("0.10.3\nfix(shell): früher");
    expect(git(addonsDir, "log", "--format=%s", "origin/main", "-2")).toBe(
      "build: SDK, CLI und UI 0.10.3\nbuild: früher",
    );
  });

  it("setzt nach „N“ auf den Ausgangs-Commit zurück, frühere Commits bleiben", async () => {
    const { root, addonsDir, catalogDir, options, deps, bases } = withEarlier({
      deps: { ask: async () => "n" },
    });
    expect(await shipCore(options, deps)).toBe(1);
    const out = deps.logs.join("\n");
    expect(out).toContain(`git -C ${root} reset --hard ${bases.root}`);
    expect(out).toContain(`git -C ${addonsDir} reset --hard ${bases.addons}`);
    expect(out).toContain(`git -C ${catalogDir} reset --hard origin/main`);
    expect(out).not.toContain(`git -C ${root} reset --hard origin/main`);
  });

  it("--continue erkennt den Release-Commit und nennt den Commit davor als Ausgangs-Commit", async () => {
    const { root, addonsDir, options, deps, bases } = withEarlier({ gh: { failCreate: true } });
    await expect(shipCore(options, deps)).rejects.toThrow("GitHub-Release 0.10.3: ");
    // Core ist gepusht, das Addons-Repo noch nicht: dort steht der Vendor-Commit über dem früheren
    deps.logs.length = 0;
    expect(await shipCore({ ...options, continue: true, dryRun: true }, deps)).toBe(0);
    const out = deps.logs.join("\n");
    expect(out).not.toContain("fix(shell): früher");
    expect(out).toContain(`  ${basename(addonsDir)}\n    ${bases.addons} build: früher`);
    expect(git(root, "rev-parse", "--short", "HEAD~1")).toBe(bases.root);
  });

  it("--dry-run nennt frühere, noch nicht gepushte Commits", async () => {
    const { root, options, deps, bases } = withEarlier();
    expect(await shipCore({ ...options, dryRun: true }, deps)).toBe(0);
    expect(deps.logs[0]).toContain(
      `dazu frühere, noch nicht gepushte Commits:\n  ${basename(root)}\n    ${bases.root} fix(shell): früher`,
    );
  });

  it.each([
    ["leere Hinweise", { notes: "" }, "„## Unveröffentlicht“ fehlt oder ist leer"],
    ["ohne Schlüssel", { deps: { env: {} } }, "VOLTGATE_RELEASE_KEY fehlt"],
    ["ohne gh-Anmeldung", { gh: { authed: false } }, "gh ist nicht angemeldet"],
  ])("bricht bei %s ab, bevor sich etwas ändert", async (_, input, message) => {
    const { root, exec, options, deps } = setup(input);
    const head = git(root, "rev-parse", "HEAD");
    await expect(shipCore(options, deps)).rejects.toThrow(message);
    expect(git(root, "rev-parse", "HEAD")).toBe(head);
    expect(git(root, "status", "--porcelain")).toBe("");
    expect(npmCalls(exec)).toEqual([]);
  });

  it("bricht bei nicht committeten Dateien im Addons-Repo ab", async () => {
    const { addonsDir, options, deps } = setup();
    writeFiles(addonsDir, { "neu.txt": "x\n" });
    await expect(shipCore(options, deps)).rejects.toThrow(`${addonsDir}: nicht committet: neu.txt`);
  });

  it("lässt test:package weg, wenn packaging/ und der Updater unverändert sind", async () => {
    const { exec, options, deps } = setup({ packagingChanged: false });
    expect(await shipCore(options, deps)).toBe(0);
    expect(npmCalls(exec)).not.toContain("run test:package");
    expect(deps.logs).toContain(
      "– test:package (packaging, packages/updater unverändert seit 0.10.2)",
    );
  });

  it("setzt nach einem Fehler beim Upload mit --continue fort und lädt nur fehlende Dateien", async () => {
    const { state, exec, options, deps } = setup({ gh: { failCreate: true } });
    await expect(shipCore(options, deps)).rejects.toThrow("GitHub-Release 0.10.3: ");
    expect(deps.logs.join("\n")).toContain("Fortsetzen: npm run ship -- core --continue");
    expect(await shipCore({ ...options, continue: true }, deps)).toBe(0);
    const uploads = exec.calls.filter((c) => c.cmd === "gh" && c.args[1] === "upload");
    expect(uploads).toHaveLength(1);
    expect(uploads[0].args.slice(3, -2).map((f) => f.split("/").at(-1))).toEqual([
      "release.json.minisig",
      "voltgate_0.10.3_arm64.deb",
      "voltgate_0.10.3_amd64.deb",
    ]);
    expect(npmCalls(exec).filter((c) => c === "run package -- --official")).toHaveLength(1);
    expect(state.assets).toHaveLength(4);
  });

  it("--dry-run ändert nichts und liefert 1 bei verletzter Vorbedingung", async () => {
    const ok = setup();
    expect(await shipCore({ ...ok.options, dryRun: true }, ok.deps)).toBe(0);
    expect(ok.deps.logs[0]).toBe(
      "ship core 0.10.2 → 0.10.3\n✓ Vorbedingungen erfüllt\nHinweise:\n- Neu: Pläne für den Speicher\ntest:package: läuft",
    );
    const empty = setup({ notes: "" });
    expect(await shipCore({ ...empty.options, dryRun: true }, empty.deps)).toBe(1);
    for (const { root, exec } of [ok, empty]) {
      expect(git(root, "status", "--porcelain")).toBe("");
      expect(npmCalls(exec)).toEqual([]);
    }
  });

  it("bricht ohne Terminal und ohne --yes vor dem Veröffentlichen ab", async () => {
    const { state, options, deps } = setup({ deps: { isTTY: false } });
    await expect(shipCore(options, deps)).rejects.toThrow("Ohne Terminal nur mit --yes");
    expect(state.created).toBeUndefined();
    const yes = setup({ deps: { isTTY: false } });
    expect(await shipCore({ ...yes.options, yes: true }, yes.deps)).toBe(0);
  });
});
