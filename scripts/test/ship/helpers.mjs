// Test-Helfer für `npm run ship`: temporäre Git-Repos mit bare `origin`, nachgebautes exec für gh, npm
// und docker (git läuft echt), nachgebautes fetch und Abhängigkeiten mit Test-Schlüsseln
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { signMinisign } from "../../lib/minisign-sign.mjs";
import { createExec, ExecError } from "../../lib/ship/exec.mjs";

const ROOT = resolve(import.meta.dirname, "../../..");
export const RELEASE_KEY = readFileSync(
  join(ROOT, "packaging/test/fixtures/test-release.key"),
  "utf8",
);
export const RELEASE_PUB = readFileSync(
  join(ROOT, "packaging/test/fixtures/test-release.pub"),
  "utf8",
);
export const CATALOG_KEY = readFileSync(join(ROOT, "e2e/fixtures/test-catalog.key"), "utf8");
export const CATALOG_PUB = readFileSync(join(ROOT, "e2e/fixtures/test-catalog.pub"), "utf8");

const temps = [];

/** git im Testrepo */
export const git = (dir, ...args) =>
  execFileSync("git", args, { cwd: dir, encoding: "utf8" }).trim();

/** Schreibt Dateien (Pfad → Inhalt; Objekte als JSON) */
export function writeFiles(dir, files) {
  for (const [path, content] of Object.entries(files)) {
    const file = join(dir, path);
    mkdirSync(dirname(file), { recursive: true });
    const text = typeof content === "string" ? content : `${JSON.stringify(content, null, 2)}\n`;
    writeFileSync(file, text);
  }
}

/** Repo `work` mit bare `origin`, erstem Commit aus `files` auf `main`, gepusht */
export function tempRepo(files) {
  const base = mkdtempSync(join(tmpdir(), "voltgate-ship-"));
  temps.push(base);
  const origin = join(base, "origin.git");
  const dir = join(base, "work");
  execFileSync("git", ["init", "-q", "--bare", "-b", "main", origin]);
  execFileSync("git", ["init", "-q", "-b", "main", dir]);
  for (const [key, value] of Object.entries(GIT_CONFIG)) git(dir, "config", key, value);
  git(dir, "remote", "add", "origin", origin);
  writeFiles(dir, files);
  commitAll(dir, "init");
  git(dir, "push", "-q", "-u", "origin", "main");
  return { base, origin, dir };
}

const GIT_CONFIG = {
  "user.name": "Test",
  "user.email": "test@example.invalid",
  "commit.gpgsign": "false",
  "tag.gpgsign": "false",
};

export function commitAll(dir, message) {
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", message);
}

/** Löscht alle temporären Repos (in afterEach) */
export function cleanupRepos() {
  for (const dir of temps.splice(0)) rmSync(dir, { recursive: true, force: true });
}

/**
 * exec wie `createExec`, aber gh, npm, docker über `handlers[cmd](args, opts)`; Aufrufe in `calls`.
 * Ein Handler signalisiert einen Fehler mit `fail(stderr)`
 */
export function fakeExec(handlers) {
  const real = createExec();
  const calls = [];
  const route =
    (kind) =>
    (cmd, args, opts = {}) => {
      if (cmd === "git") return real[kind](cmd, args, opts);
      calls.push({ cmd, args, cwd: opts.cwd, input: opts.input });
      const handler = handlers[cmd];
      if (!handler) throw new Error(`unerwarteter Aufruf: ${cmd} ${args.join(" ")}`);
      if (kind === "ok") return okOf(() => handler(args, opts));
      const out = handler(args, opts);
      return kind === "capture" ? (out ?? "") : undefined;
    };
  return { run: route("run"), capture: route("capture"), ok: route("ok"), calls };
}

function okOf(fn) {
  try {
    fn();
    return true;
  } catch (err) {
    if (err instanceof ExecError) return false;
    throw err;
  }
}

/** Fehler eines Kindprozesses wie von `createExec` */
export function fail(stderr, status = 1) {
  throw new ExecError("fake", stderr, status);
}

/** fetch über eine Tabelle URL (ohne Query) → Inhalt bzw. Funktion; fehlend = 404. URLs in `urls` */
export function fakeFetch(table) {
  const urls = [];
  const fetch = async (url) => {
    urls.push(url);
    const entry = table[url.split("?")[0]];
    const body = typeof entry === "function" ? entry() : entry;
    return body === undefined ? new Response(null, { status: 404 }) : new Response(body);
  };
  return { fetch, urls };
}

/** Abhängigkeiten der Abläufe mit Testuhr; `log` sammelt Zeilen */
export function testDeps(exec, overrides = {}) {
  const clock = { t: Date.parse("2026-12-20T10:00:00Z") };
  const logs = [];
  return {
    exec,
    fetch: overrides.fetch ?? fakeFetch({}).fetch,
    ask: async () => "j",
    isTTY: true,
    now: () => clock.t,
    sleep: async (ms) => {
      clock.t += ms;
    },
    log: (line) => logs.push(line),
    env: { VOLTGATE_RELEASE_KEY: "/schluessel/release.key" },
    keys: { release: RELEASE_PUB, catalog: CATALOG_PUB },
    logs,
    clock,
    ...overrides,
  };
}

/**
 * Signiertes Release wie `npm run package` in `dir` (`dist/releases/<version>`): zwei kleine .deb,
 * release.json und Signatur mit `key`
 */
export function writeRelease(dir, version, notes, key = RELEASE_KEY) {
  mkdirSync(dir, { recursive: true });
  const assets = ["arm64", "amd64"].map((arch) => {
    const name = `voltgate_${version}_${arch}.deb`;
    const bytes = Buffer.from(`deb ${version} ${arch}`);
    writeFileSync(join(dir, name), bytes);
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    return { name, arch, sha256, size: bytes.length };
  });
  const manifest = {
    version,
    api: "1.0.0-beta.43",
    publishedAt: "2026-12-20T10:00:00Z",
    notes,
    assets,
  };
  const data = Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`);
  writeFileSync(join(dir, "release.json"), data);
  writeFileSync(join(dir, "release.json.minisig"), signMinisign(data, key, `voltgate ${version}`));
}

/** Signierter Katalog-Index wie von Pages: `{index, sig}` als Buffer bzw. Text */
export function signedIndex(index, key = CATALOG_KEY) {
  const data = Buffer.from(JSON.stringify(index));
  return { data, sig: signMinisign(data, key, "voltgate catalog") };
}
