// Ablauf des Updaters mit Fakes für dpkg/apt/systemctl und einem signierten Fake-Release (Test-Schlüssel);
// Snapshots und Restore laufen echt gegen SQLite-Dateien in einem Temp-Ordner
import { createHash } from "node:crypto";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { beforeEach, describe, expect, it } from "vitest";
import { signMinisign } from "../../../scripts/lib/minisign-sign.mjs";
import type { UpdaterDeps } from "../src/context.js";
import type { SystemTools } from "../src/dpkg.js";
import { runUpdate } from "../src/run.js";
import { pruneSnapshots, restoreDatabases, snapshotDatabases } from "../src/snapshot.js";

const FIXTURES = resolve(import.meta.dirname, "../../../packaging/test/fixtures");
const SECRET = readFileSync(join(FIXTURES, "test-release.key"), "utf8");
const PUBLIC = readFileSync(join(FIXTURES, "test-release.pub"), "utf8");
const RELEASE_URL = "http://releases.test/latest";

interface Env {
  deps: UpdaterDeps;
  calls: string[];
  dataDir: string;
  stateDir: string;
  requestFile: string;
  logs: string[];
  /** Pakete und Releases je Version */
  publish: (version: string, opts?: { sha?: string }) => void;
  /** Version, deren Start health.json schreibt */
  healthyVersions: Set<string>;
}

const debName = (v: string) => `voltgate_${v}_arm64.deb`;

function setup(installed = "1.0.0"): Env {
  // realpath: tmpdir() ist unter macOS ein Symlink (/var → /private/var)
  const root = realpathSync(mkdtempSync(join(tmpdir(), "voltgate-updater-")));
  const dataDir = join(root, "data");
  const stateDir = join(root, "state");
  const requestDir = join(stateDir, "request");
  mkdirSync(dataDir, { recursive: true });
  mkdirSync(requestDir, { recursive: true });
  chmodSync(requestDir, 0o1730);
  createDb(join(dataDir, "voltgate.db"), "vorher");
  createDb(join(dataDir, "history.db"), "vorher");
  const files = new Map<string, Uint8Array>();
  const calls: string[] = [];
  const logs: string[] = [];
  const healthyVersions = new Set<string>();
  let current = installed;
  let clock = Date.parse("2026-12-14T10:00:00Z");

  const publish = (version: string, opts: { sha?: string } = {}) => {
    const deb = Buffer.from(`Package: voltgate\nVersion: ${version}\n`);
    const sha = opts.sha ?? createHash("sha256").update(deb).digest("hex");
    const manifest = JSON.stringify({
      version,
      api: "1.0.0-beta.9",
      publishedAt: "2026-12-14T10:00:00Z",
      notes: "",
      assets: [{ name: debName(version), arch: "arm64", sha256: sha, size: deb.length }],
    });
    const base = `http://releases.test/${version}`;
    for (const prefix of [base, RELEASE_URL]) {
      files.set(`${prefix}/release.json`, Buffer.from(manifest));
      files.set(
        `${prefix}/release.json.minisig`,
        Buffer.from(signMinisign(Buffer.from(manifest), SECRET, version)),
      );
    }
    files.set(`${base}/${debName(version)}`, deb);
  };

  const fetchFn = (async (input: string | URL | Request) => {
    const body = files.get(urlOf(input));
    return body ? new Response(body) : new Response("fehlt", { status: 404 });
  }) as typeof fetch;

  const versionOf = (file: string) => /Version: (\S+)/.exec(readFileSync(file, "utf8"))?.[1] ?? "";
  const system: SystemTools = {
    installedVersion: async () => current,
    architecture: async () => "arm64",
    debFields: async (file) => ({ package: "voltgate", version: versionOf(file) }),
    simulateInstall: async () => ["voltgate"],
    aptInstall: async (file, opts) => {
      const version = versionOf(file);
      calls.push(`apt ${version}${opts?.allowDowngrades ? " downgrade" : ""}`);
      if (version === "6.6.6") throw new Error("dpkg: Fehler beim Bearbeiten");
      current = version;
      // Start der neuen Version: Migration ändert die DB, gesunde Versionen schreiben health.json
      writeMarker(join(dataDir, "voltgate.db"), `von ${version}`);
      if (healthyVersions.has(version)) writeHealth(dataDir, version, clock + 1000);
    },
    stopService: async () => void calls.push("stop"),
  };

  const deps: UpdaterDeps = {
    config: { releaseUrl: RELEASE_URL, releaseKey: PUBLIC, dataDir },
    stateDir,
    requestFile: join(requestDir, "request.json"),
    requestOwnerUid: process.getuid?.() ?? 0,
    tmpDir: root,
    logger: {
      info: (msg, f) => void logs.push(`info ${msg} ${JSON.stringify(f ?? {})}`),
      warn: (msg, f) => void logs.push(`warn ${msg} ${JSON.stringify(f ?? {})}`),
      error: (msg, f) => void logs.push(`error ${msg} ${JSON.stringify(f ?? {})}`),
    },
    system,
    asServiceUser: async (command, version) => {
      calls.push(`${command} ${version}`);
      if (command === "snapshot") await snapshotDatabases(dataDir, version);
      if (command === "restore") await restoreDatabases(dataDir, version);
      if (command === "prune") await pruneSnapshots(dataDir, version);
    },
    fetch: fetchFn,
    now: () => clock,
    sleep: async (ms) => void (clock += ms),
    healthTimeoutMs: 10_000,
  };
  return {
    deps,
    calls,
    dataDir,
    stateDir,
    requestFile: deps.requestFile,
    logs,
    publish,
    healthyVersions,
  };
}

function createDb(path: string, marker: string) {
  const db = new DatabaseSync(path);
  db.exec("PRAGMA journal_mode = WAL; CREATE TABLE marker (value TEXT)");
  db.prepare("INSERT INTO marker VALUES (?)").run(marker);
  db.close();
}

function writeMarker(path: string, marker: string) {
  const db = new DatabaseSync(path);
  db.prepare("UPDATE marker SET value = ?").run(marker);
  db.close();
}

function readMarker(path: string): string {
  const db = new DatabaseSync(path);
  const row = db.prepare("SELECT value FROM marker").get();
  db.close();
  return String(row?.value);
}

function writeHealth(dataDir: string, version: string, startedAt: number) {
  mkdirSync(join(dataDir, "update"), { recursive: true });
  const report = { version, startedAt: new Date(startedAt).toISOString(), ok: true };
  writeFileSync(join(dataDir, "update", "health.json"), JSON.stringify(report));
}

function request(env: Env, version: string) {
  writeFileSync(env.requestFile, JSON.stringify({ id: "0123abcd", version }));
}

function status(env: Env) {
  return JSON.parse(readFileSync(join(env.stateDir, "status.json"), "utf8"));
}

let env: Env;
beforeEach(() => {
  env = setup();
  env.publish("1.0.0");
});

describe("runUpdate", () => {
  it("tut ohne Anforderung nichts", async () => {
    expect(await runUpdate(env.deps)).toBe(true);
    expect(env.calls).toEqual([]);
  });

  it("installiert, wartet auf health.json, cacht das Paket und räumt alte Snapshots auf", async () => {
    env.publish("1.1.0");
    env.healthyVersions.add("1.1.0");
    writeFileSync(join(env.dataDir, "update-old"), "");
    mkdirSync(join(env.dataDir, "update"), { recursive: true });
    writeFileSync(join(env.dataDir, "update", "voltgate.db.pre-0.9.0"), "alt");
    request(env, "1.1.0");
    expect(await runUpdate(env.deps)).toBe(true);
    expect(env.calls).toEqual(["snapshot 1.1.0", "apt 1.1.0", "prune 1.1.0"]);
    expect(status(env)).toMatchObject({ id: "0123abcd", state: "done", version: "1.1.0" });
    expect(readFileSync(join(env.stateDir, "installed.deb"), "utf8")).toContain("Version: 1.1.0");
    expect(existsSync(join(env.dataDir, "update", "voltgate.db.pre-0.9.0"))).toBe(false);
    expect(existsSync(join(env.dataDir, "update", "voltgate.db.pre-1.1.0"))).toBe(true);
    expect(existsSync(env.requestFile)).toBe(false);
  });

  it("rollt zurück, wenn die neue Version kein health.json meldet", async () => {
    env.publish("1.1.0");
    env.healthyVersions.add("1.0.0");
    request(env, "1.1.0");
    expect(await runUpdate(env.deps)).toBe(false);
    expect(env.calls).toEqual([
      "snapshot 1.1.0",
      "apt 1.1.0",
      "stop",
      "restore 1.1.0",
      "apt 1.0.0 downgrade",
    ]);
    expect(status(env)).toEqual({
      ...{ id: "0123abcd", state: "rolled-back", version: "1.1.0", at: expect.any(String) },
      code: "update-unhealthy",
      message: "1.1.0 did not report healthy (health.json); rolled back to 1.0.0",
      details: { installed: "1.0.0" },
    });
    expect(readMarker(join(env.dataDir, "history.db"))).toBe("vorher");
  });

  it("spielt die alte Datenbank zurück, nicht die migrierte", async () => {
    env.publish("1.1.0");
    request(env, "1.1.0");
    const restored: string[] = [];
    const restore = env.deps.asServiceUser;
    env.deps.asServiceUser = async (command, version) => {
      await restore(command, version);
      if (command === "restore") restored.push(readMarker(join(env.dataDir, "voltgate.db")));
    };
    await runUpdate(env.deps);
    expect(restored).toEqual(["vorher"]);
    expect(existsSync(join(env.dataDir, "voltgate.db-wal"))).toBe(false);
    expect(status(env)).toMatchObject({
      ...{ state: "rolled-back", code: "update-rollback-unhealthy" },
      details: { installed: "1.0.0" },
    });
    expect(status(env).message).toBe(
      "1.1.0 did not report healthy (health.json); rolled back to 1.0.0, which did not report healthy either",
    );
  });

  it("rollt zurück, wenn apt-get scheitert", async () => {
    env.publish("6.6.6");
    env.healthyVersions.add("1.0.0");
    request(env, "6.6.6");
    expect(await runUpdate(env.deps)).toBe(false);
    expect(env.calls).toContain("apt 1.0.0 downgrade");
    expect(status(env)).toMatchObject({ state: "rolled-back", code: "update-install-failed" });
    expect(status(env).message).toContain("installing 6.6.6 failed");
    expect(status(env).details).toEqual({ installed: "1.0.0" });
  });

  it("nutzt den Cache installed.deb statt das alte Release zu laden", async () => {
    env.publish("1.1.0");
    mkdirSync(env.stateDir, { recursive: true });
    writeFileSync(join(env.stateDir, "installed.deb"), "Package: voltgate\nVersion: 1.0.0\n");
    env = { ...env, deps: { ...env.deps, config: { ...env.deps.config } } };
    const fetchFn = env.deps.fetch!;
    const urls: string[] = [];
    env.deps.fetch = async (input: string | URL | Request) => {
      urls.push(urlOf(input));
      return fetchFn(input);
    };
    env.healthyVersions.add("1.1.0");
    request(env, "1.1.0");
    expect(await runUpdate(env.deps)).toBe(true);
    expect(urls.some((url) => url.includes("v1.0.0"))).toBe(false);
  });

  it("bricht vor der Installation ab, wenn es kein Paket der installierten Version gibt", async () => {
    env = setup("0.5.0");
    env.publish("1.1.0");
    request(env, "1.1.0");
    expect(await runUpdate(env.deps)).toBe(false);
    expect(env.calls).toEqual([]);
    expect(status(env)).toMatchObject({ state: "failed", code: "update-rollback-missing" });
    expect(status(env).message).toContain("no package of 0.5.0 for a rollback");
  });

  it("lehnt eine falsche Prüfsumme und eine andere Version ab", async () => {
    env.publish("1.1.0", { sha: "0".repeat(64) });
    request(env, "1.1.0");
    expect(await runUpdate(env.deps)).toBe(false);
    expect(status(env)).toMatchObject({ state: "failed", code: "update-package-invalid" });
    expect(status(env).message).toContain("checksum of voltgate_1.1.0_arm64.deb does not match");
    request(env, "9.9.9");
    expect(await runUpdate(env.deps)).toBe(false);
    expect(status(env)).toMatchObject({
      ...{ state: "failed", code: "update-outdated", details: { latest: "1.1.0" } },
      message: "requested 9.9.9, the release offers 1.1.0",
    });
    expect(env.calls).toEqual([]);
  });

  it("lehnt ein Release mit fremder Signatur ab", async () => {
    env.publish("1.1.0");
    env.deps.config.releaseKey = readFileSync(join(FIXTURES, "other.pub"), "utf8");
    request(env, "1.1.0");
    expect(await runUpdate(env.deps)).toBe(false);
    expect(status(env)).toMatchObject({ state: "failed", code: "release-invalid" });
    expect(status(env).message).toContain("release.json rejected");
  });

  it("nennt je Ursache vor der Installation einen Code und ändert nichts", async () => {
    const cases: [string, string, (env: Env) => void][] = [
      [
        "update-unavailable",
        "1.1.0 is not newer",
        (e) => (e.deps.system.installedVersion = async () => "1.1.0"),
      ],
      [
        "update-package-invalid",
        "has no package for riscv64",
        (e) => (e.deps.system.architecture = async () => "riscv64"),
      ],
      [
        "update-package-invalid",
        "expected voltgate 1.1.0",
        (e) => (e.deps.system.debFields = async () => ({ package: "anders", version: "1.1.0" })),
      ],
      [
        "update-package-invalid",
        "would change other packages: libc6",
        (e) => (e.deps.system.simulateInstall = async () => ["voltgate", "libc6"]),
      ],
      ["release-key-missing", "", (e) => (e.deps.config.releaseKey = "")],
      [
        "download-failed",
        "answered 404",
        (e) => (e.deps.config.releaseUrl = "http://releases.test/fehlt"),
      ],
      [
        "update-failed",
        "disk full",
        (e) => (e.deps.system.architecture = () => Promise.reject(new Error("disk full"))),
      ],
    ];
    for (const [code, message, change] of cases) {
      env = setup();
      env.publish("1.0.0");
      env.publish("1.1.0");
      change(env);
      request(env, "1.1.0");
      expect(await runUpdate(env.deps), code).toBe(false);
      expect(status(env), code).toMatchObject({ state: "failed", code });
      expect(status(env).message).toContain(message);
      expect(env.logs.at(-1)).toContain(`"code":"${code}"`);
      expect(env.calls).toEqual([]);
      expect(existsSync(join(env.stateDir, "installed.deb"))).toBe(false);
    }
  });

  it("reicht einen gescheiterten Abruf des Pakets unverändert weiter", async () => {
    env.publish("1.1.0");
    const fetchFn = env.deps.fetch!;
    env.deps.fetch = async (input: string | URL | Request) =>
      urlOf(input).endsWith(".deb") ? new Response("", { status: 503 }) : fetchFn(input);
    request(env, "1.1.0");
    expect(await runUpdate(env.deps)).toBe(false);
    expect(status(env)).toMatchObject({ code: "download-failed", details: { status: 503 } });
  });

  it("folgt einem Symlink als Anforderung nicht", async () => {
    const { symlinkSync } = await import("node:fs");
    symlinkSync("/etc/hosts", env.requestFile);
    expect(await runUpdate(env.deps)).toBe(false);
    expect(env.logs.join("\n")).toContain("is a symlink");
    expect(existsSync(env.requestFile)).toBe(false);
  });
});

function urlOf(input: string | URL | Request): string {
  if (typeof input === "string") return input;
  return input instanceof URL ? input.href : input.url;
}
