import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createExec } from "../../lib/ship/exec.mjs";
import {
  changedFiles,
  changedSince,
  commit,
  latestVersionTag,
  localTag,
  push,
  remoteTag,
  repoProblems,
  tag,
} from "../../lib/ship/git.mjs";
import { cleanupRepos, commitAll, git, tempRepo, writeFiles } from "./helpers.mjs";

afterEach(cleanupRepos);
const exec = createExec();

describe("repoProblems", () => {
  it("ist leer für einen sauberen, gepushten main", () => {
    const { dir } = tempRepo({ "a.txt": "a\n" });
    expect(repoProblems(exec, dir)).toEqual([]);
  });

  it("meldet anderen Branch", () => {
    const { dir } = tempRepo({ "a.txt": "a\n" });
    git(dir, "checkout", "-q", "-b", "feature");
    expect(repoProblems(exec, dir)).toEqual([`${dir}: Branch feature statt main`]);
  });

  it("meldet nicht committete Dateien mit vollem Namen, außer erlaubten", () => {
    const { dir } = tempRepo({ "CLAUDE.md": "a\n", "addons/x.yaml": "a\n" });
    writeFiles(dir, { "CLAUDE.md": "b\n", "addons/x.yaml": "b\n", "neu.txt": "n\n" });
    expect(changedFiles(exec, dir)).toEqual(["CLAUDE.md", "addons/x.yaml", "neu.txt"]);
    const allowDirty = (file) => file.startsWith("addons/");
    expect(repoProblems(exec, dir, { allowDirty })).toEqual([
      `${dir}: nicht committet: CLAUDE.md, neu.txt`,
    ]);
  });

  it("meldet Commits hinter und vor origin; --continue erlaubt eigene Commits davor", () => {
    const { base, dir, origin } = tempRepo({ "a.txt": "a\n" });
    const other = join(base, "other");
    execFileSync("git", ["clone", "-q", origin, other]);
    writeFiles(other, { "b.txt": "b\n" });
    git(
      other,
      "-c",
      "user.name=T",
      "-c",
      "user.email=t@x.invalid",
      "commit",
      "-q",
      "--allow-empty",
      "-m",
      "x",
    );
    git(other, "push", "-q", "origin", "main");
    expect(repoProblems(exec, dir)).toEqual([`${dir}: 1 Commit(s) hinter origin/main`]);
    git(dir, "pull", "-q", "origin", "main");
    writeFiles(dir, { "c.txt": "c\n" });
    commitAll(dir, "lokal");
    expect(repoProblems(exec, dir)).toEqual([`${dir}: 1 Commit(s) vor origin/main`]);
    expect(repoProblems(exec, dir, { allowAhead: true })).toEqual([]);
  });
});

describe("Tags", () => {
  it("findet den höchsten Versions-Tag und Änderungen seitdem", () => {
    const { dir } = tempRepo({ "packaging/a.txt": "a\n", "src/x.ts": "x\n" });
    for (const name of ["0.9.0", "0.10.2", "v1.0.0", "0.10.10-beta"]) git(dir, "tag", name);
    expect(latestVersionTag(exec, dir)).toBe("0.10.2");
    expect(latestVersionTag(exec, dir, "0.10.2")).toBe("0.9.0");
    writeFiles(dir, { "src/x.ts": "y\n" });
    commitAll(dir, "src");
    expect(changedSince(exec, dir, "0.10.2", ["packaging"])).toBe(false);
    writeFiles(dir, { "packaging/a.txt": "b\n" });
    commitAll(dir, "packaging");
    expect(changedSince(exec, dir, "0.10.2", ["packaging"])).toBe(true);
    expect(changedSince(exec, dir, null, ["packaging"])).toBe(true);
  });

  it("Commit mit Signed-off-by, annotierter Tag lokal und nach dem Push auf origin", () => {
    const { dir } = tempRepo({ "package.json": "{}\n" });
    writeFiles(dir, { "package.json": '{"version":"1.0.0"}\n' });
    const sha = commit(exec, dir, "1.0.0\n\n- Neu\n", ["package.json"]);
    expect(git(dir, "log", "-1", "--format=%B")).toMatch(
      /^1\.0\.0\n\n- Neu\n\nSigned-off-by: Test/,
    );
    tag(exec, dir, "1.0.0");
    expect(git(dir, "cat-file", "-t", "1.0.0")).toBe("tag");
    expect(localTag(exec, dir, "1.0.0")).toBe(sha);
    expect(localTag(exec, dir, "2.0.0")).toBeNull();
    expect(remoteTag(exec, dir, "1.0.0")).toBeNull();
    push(exec, dir, "1.0.0");
    expect(remoteTag(exec, dir, "1.0.0")).toBe(sha);
  });
});
