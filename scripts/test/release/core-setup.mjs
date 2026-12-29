// Aufbau für die Tests von `release core`: drei Repos, npm wie im echten Repo, GitHub mit Entwurf und
// SHA-256 je Datei, minisign mit Passwort
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { releaseNotes } from "@voltgate/sdk/internal";
import { signMinisign } from "../../lib/minisign-sign.mjs";
import {
  commitAll,
  fail,
  fakeExec,
  git,
  protectedKeyFile,
  RELEASE_KEY,
  tempRepo,
  testDeps,
  writeFiles,
  writeRelease,
} from "./helpers.mjs";

const BASE = "https://github.com/voltgate/voltgate/releases";
export const NOTES = "- Neu: Pläne für den Speicher";
const RELEASES = (notes) =>
  `# Releases\n\n## Unveröffentlicht\n\n${notes}\n\n## 0.10.2 (19.12.2026)\n\n- alt\n`;

export const sbomOf = (version) => ({ metadata: { component: { version } } });

/** Core-Repo mit Tag 0.10.2; `packagingChanged` ändert danach packaging/ */
function coreRepo({ notes = NOTES, packagingChanged = true }) {
  const files = {
    ".gitignore": "dist/\nnode_modules/\n",
    "package.json": { name: "voltgate", version: "0.10.2" },
    "package-lock.json": { name: "voltgate", version: "0.10.2" },
    "packages/sdk/package.json": { name: "@voltgate/sdk", version: "0.10.2" },
    "packages/cli/package.json": {
      name: "@voltgate/cli",
      version: "0.10.2",
      dependencies: { "@voltgate/sdk": "^0.10.2" },
    },
    // Der Versionssprung ändert den Updater wie im echten Repo
    "packages/updater/package.json": { name: "@voltgate/updater", version: "0.10.2" },
    "RELEASES.md": RELEASES(notes),
    "sbom.json": sbomOf("0.10.2"),
    "packaging/a.txt": "a\n",
  };
  return tempRepo(files, packagingChanged ? releasedAndChanged : released).dir;
}

function released(dir) {
  git(dir, "tag", "-a", "0.10.2", "-m", "0.10.2");
  git(dir, "push", "-q", "origin", "0.10.2");
}

function releasedAndChanged(dir) {
  released(dir);
  writeFiles(dir, { "packaging/a.txt": "b\n" });
  commitAll(dir, "fix(packaging): x");
  git(dir, "push", "-q", "origin", "main");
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

/**
 * npm wie im echten Repo: package baut ein unsigniertes Release, sdk:pack erneuert den Vendor.
 * `state.failNpm` lässt ein Skript einmal scheitern, `state.during[<skript>]` läuft nebenher
 */
function npmHandler(root, state) {
  return (args, { cwd }) => {
    if (args[0] === "sbom") return JSON.stringify(sbomOf(coreVersion(root)));
    const version = coreVersion(root);
    if (args[1] === state.failNpm) {
      state.failNpm = null;
      return fail(`${args[1]} failed`);
    }
    if (args.join(" ") === "run package -- --official --unsigned") {
      const notes = releaseNotes(readFileSync(join(root, "RELEASES.md"), "utf8"), version);
      writeRelease(join(root, "dist/releases", version), version, notes, null);
    }
    if (args[1] === "sdk:pack") {
      writeFiles(cwd, { "vendor/voltgate-sdk.tgz": `${version}\n` });
      writeFiles(cwd, { "node_modules/@voltgate/sdk/package.json": { version } });
    }
    state.during[args[1]]?.();
    return "";
  };
}

/** Dateien eines gh-Aufrufs (absolute Pfade) mit Inhalt */
const filesOf = (args) =>
  args.filter((a) => a.startsWith("/")).map((file) => [basename(file), readFileSync(file)]);

const digest = (bytes) => `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
export const remoteTagExists = (root) =>
  git(root, "ls-remote", "--tags", "origin", "refs/tags/0.10.3") !== "";

/** GitHub mit einem Release (`state.release`: Entwurf oder öffentlich); `state.failGh` scheitert einmal */
function ghHandler(root, state) {
  const commands = {
    "auth status": () => (state.authed === false ? fail("not logged in") : ""),
    "release view": () => viewRelease(state.release),
    "release create": (args, opts) => {
      if (!args.includes("--draft")) throw new Error("Core-Release ohne --draft");
      const files = filesOf(args);
      if (state.partialUpload) files.pop();
      state.release = { isDraft: true, files: new Map(files), notes: opts.input };
    },
    "release upload": (args) => {
      if (!state.release.isDraft) throw new Error("ändert ein veröffentlichtes Release");
      for (const [name, bytes] of filesOf(args)) state.release.files.set(name, bytes);
      state.uploads.push(filesOf(args).map(([name]) => name));
      state.tagAtUpload = remoteTagExists(root);
    },
    "release edit": () => {
      if (!remoteTagExists(root)) fail("tag 0.10.3 doesn't exist");
      state.release.isDraft = false;
    },
  };
  return (args, opts) => {
    const name = args.slice(0, 2).join(" ");
    if (!commands[name]) throw new Error(`unerwartet: gh ${name}`);
    const out = commands[name](args, opts) ?? "";
    if (state.failGh !== name) return out;
    state.failGh = null;
    return fail("HTTP 502");
  };
}

function viewRelease(release) {
  if (!release) return fail("release not found");
  const assets = [...release.files].map(([name, bytes]) => ({ name, digest: digest(bytes) }));
  return JSON.stringify({ isDraft: release.isDraft, assets });
}

/** minisign: `state.passwords` nennt je Versuch den Exit-Code (`null` = Signal), danach gelingt es */
function minisignHandler(state) {
  return (args) => {
    if (args[0] === "-v") return "";
    if (state.passwords.length) return fail("Wrong password", state.passwords.shift());
    const file = args.at(-1);
    state.during.minisign?.();
    const text = signMinisign(readFileSync(file), state.signKey, "voltgate 0.10.3");
    writeFileSync(`${file}.minisig`, text);
    return "";
  };
}

/** `latest/download` liefert nur ein veröffentlichtes Release */
const latestFetch = (state) => async (url) => {
  const name = url.startsWith(`${BASE}/latest/download/`) && url.split("/").at(-1);
  const bytes = state.release && !state.release.isDraft && state.release.files.get(name);
  return bytes ? new Response(bytes) : new Response(null, { status: 404 });
};

const newState = () => ({
  release: null,
  uploads: [],
  during: {},
  passwords: [],
  signKey: RELEASE_KEY,
});

/** `password: true` nimmt einen Schlüssel mit Passwort (nachgebautes minisign) */
export function setup({ notes, packagingChanged, password = false, gh = {}, deps = {} } = {}) {
  const root = coreRepo({ notes, packagingChanged });
  const [addonsDir, catalogDir] = [vendorRepo(), vendorRepo()];
  const state = { ...newState(), ...gh };
  const exec = fakeExec({
    npm: npmHandler(root, state),
    gh: ghHandler(root, state),
    docker: () => "",
    minisign: minisignHandler(state),
    osascript: () => "",
  });
  if (password) deps.env = { VOLTGATE_RELEASE_KEY: protectedKeyFile() };
  const options = { root, addonsDir, catalogDir, level: "patch", vendor: true };
  const all = testDeps(exec, { fetch: latestFetch(state), ...deps });
  return { root, addonsDir, catalogDir, state, exec, options, deps: all };
}

export const npmCalls = (exec) =>
  exec.calls
    .filter((c) => c.cmd === "npm")
    .map((c) => c.args.join(" ").replace(/ -- --reporter.*/, ""));
/** gh-Aufrufe, die etwas ändern, und interaktive Aufrufe in ihrer Reihenfolge */
export const effects = (exec) =>
  exec.calls
    .filter((c) => c.kind === "interactive" || (c.cmd === "gh" && c.kind === "run"))
    .map((c) => (c.cmd === "gh" ? c.args.slice(0, 2).join(" ") : `${c.kind} ${c.cmd}`));
export const originMain = (dir) =>
  git(dir, "ls-remote", "origin", "refs/heads/main").split("\t")[0];
export const DEBS = ["voltgate_0.10.3_arm64.deb", "voltgate_0.10.3_amd64.deb"];

export const countNpm = (exec, script) =>
  npmCalls(exec).filter((c) => c === `run ${script}`).length;
export const PACKAGE = "package -- --official --unsigned";

/** Je ein früherer, noch nicht gepushter Commit im Core- und im Addons-Repo */
export function withEarlier(input = {}) {
  const ctx = setup(input);
  writeFiles(ctx.root, { "docs/a.md": "a\n" });
  commitAll(ctx.root, "fix(shell): früher");
  writeFiles(ctx.addonsDir, { "a.txt": "a\n" });
  commitAll(ctx.addonsDir, "build: früher");
  const short = (dir) => git(dir, "rev-parse", "--short", "HEAD");
  return { ...ctx, bases: { root: short(ctx.root), addons: short(ctx.addonsDir) } };
}

/** Fremde Datei bzw. fremder Commit in `dir` */
export const edit = (dir) => writeFiles(dir, { "eigen.txt": "x\n" });
export const editAndCommit = (dir) => {
  edit(dir);
  commitAll(dir, "feat: nebenher");
};
