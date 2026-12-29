// Test-Helfer für `npm run release`: temporäre Git-Repos mit bare `origin`, nachgebautes exec für gh, npm
// und docker (git läuft echt), nachgebautes fetch und Abhängigkeiten mit Test-Schlüsseln
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { afterAll } from "vitest";
import { signMinisign } from "../../lib/minisign-sign.mjs";
import { createExec, ExecError, okOf } from "../../lib/release/exec.mjs";

const ROOT = resolve(import.meta.dirname, "../../..");
/** Pfad des Test-Schlüssels ohne Passwort, wie in VOLTGATE_RELEASE_KEY */
export const RELEASE_KEY_FILE = join(ROOT, "packaging/test/fixtures/test-release.key");
export const RELEASE_KEY = readFileSync(RELEASE_KEY_FILE, "utf8");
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

/**
 * Repo `work` mit bare `origin`, erstem Commit aus `files` auf `main`, gepusht; `prepare(dir)` ergänzt
 * Tags und Commits. Gleiche Repos entstehen je Testdatei nur einmal und werden danach kopiert
 */
export function tempRepo(files, prepare = () => {}) {
  const key = JSON.stringify([files, prepare.toString()]);
  if (!templates.has(key)) templates.set(key, createRepo(files, prepare));
  const base = mkdtempSync(join(tmpdir(), "voltgate-release-"));
  temps.push(base);
  cpSync(templates.get(key), base, { recursive: true });
  return { base, origin: join(base, "origin.git"), dir: join(base, "work") };
}

const templates = new Map();
afterAll(() => {
  for (const dir of templates.values()) rmSync(dir, { recursive: true, force: true });
});

function createRepo(files, prepare) {
  const base = mkdtempSync(join(tmpdir(), "voltgate-release-template-"));
  const dir = join(base, "work");
  const init = ["init", "-q", "-b", "main", "--template="];
  execFileSync("git", [...init, "--bare", join(base, "origin.git")]);
  execFileSync("git", [...init, dir]);
  for (const [key, value] of Object.entries(GIT_CONFIG)) git(dir, "config", key, value);
  // Relativ, damit die Kopie auf ihr eigenes origin zeigt
  git(dir, "remote", "add", "origin", "../origin.git");
  writeFiles(dir, files);
  commitAll(dir, "init");
  git(dir, "push", "-q", "-u", "origin", "main");
  prepare(dir);
  return base;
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
 * exec wie `createExec`, aber gh, npm, docker, … über `handlers[cmd](args, opts)`; Aufrufe in `calls`
 * (mit `kind`). Ein Handler signalisiert einen Fehler mit `fail(stderr)`; bei `run` gehen seine Zeilen an
 * das Ziel von `pipeTo`
 */
export function fakeExec(handlers) {
  const real = createExec();
  const calls = [];
  let sink = { line: () => {} };
  const lines = (out) => (out ? out.split("\n").forEach((line) => sink.line(line)) : undefined);
  const route =
    (kind) =>
    (cmd, args, opts = {}) => {
      if (cmd === "git") return real[kind](cmd, args, opts);
      calls.push({ kind, cmd, args, cwd: opts.cwd, input: opts.input });
      const handler = handlers[cmd];
      if (!handler) throw new Error(`unerwarteter Aufruf: ${cmd} ${args.join(" ")}`);
      if (kind === "ok") return okOf(() => handler(args, opts));
      const out = handler(args, opts);
      return kind === "run" ? lines(out) : (out ?? "");
    };
  const later = (call) => async (cmd, args, opts) => call(cmd, args, opts);
  return {
    pipeTo: (target) => (sink = target),
    run: later(route("run")),
    interactive: later(route("interactive")),
    capture: route("capture"),
    ok: route("ok"),
    calls,
  };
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

/** Abhängigkeiten der Abläufe mit Testuhr; `log` und die Checkliste (ohne Terminal) sammeln in `logs` */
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
    out: { isTTY: false, write: (text) => logs.push(text.replace(/\n$/, "")) },
    platform: "linux",
    env: { VOLTGATE_RELEASE_KEY: RELEASE_KEY_FILE },
    keys: { release: RELEASE_PUB, catalog: CATALOG_PUB },
    logs,
    clock,
    ...overrides,
  };
}

/**
 * Schlüsseldatei mit Passwort: Nur der Aufbau zählt (KDF `Sc` statt ohne), das Signieren übernimmt in den
 * Tests ein nachgebautes minisign mit dem Schlüssel ohne Passwort
 */
export function protectedKeyFile() {
  const [comment, line] = RELEASE_KEY.split("\n");
  const raw = Buffer.from(line, "base64");
  raw.write("Sc", 2, "latin1");
  const dir = mkdtempSync(join(tmpdir(), "voltgate-release-key-"));
  temps.push(dir);
  writeFiles(dir, { "release.key": `${comment}\n${raw.toString("base64")}\n` });
  return join(dir, "release.key");
}

/**
 * Release wie `npm run package` in `dir` (`dist/releases/<version>`): zwei kleine .deb, release.json und
 * Signatur mit `key`; mit `key: null` ohne Signatur (`--unsigned`)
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
  const signature = join(dir, "release.json.minisig");
  if (key) writeFileSync(signature, signMinisign(data, key, `voltgate ${version}`));
  else rmSync(signature, { force: true });
}

/** Signierter Katalog-Index wie von Pages: `{index, sig}` als Buffer bzw. Text */
export function signedIndex(index, key = CATALOG_KEY) {
  const data = Buffer.from(JSON.stringify(index));
  return { data, sig: signMinisign(data, key, "voltgate catalog") };
}
