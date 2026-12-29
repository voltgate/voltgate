import { existsSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { isUnencrypted, signRelease } from "../../lib/release-sign.mjs";
import { verifyReleaseSignature } from "../../lib/release/verify.mjs";
import {
  cleanupRepos,
  fail,
  fakeExec,
  protectedKeyFile,
  RELEASE_KEY,
  RELEASE_KEY_FILE,
  RELEASE_PUB,
} from "./helpers.mjs";

afterEach(cleanupRepos);

/** release.json neben einem Schlüssel mit Passwort */
function setup() {
  const key = protectedKeyFile();
  const file = join(dirname(key), "release.json");
  writeFileSync(file, "{}\n");
  return { key, file };
}

describe("signRelease", () => {
  it("signiert mit einem Schlüssel ohne Passwort selbst", async () => {
    const { file } = setup();
    const exec = fakeExec({});
    await signRelease(file, RELEASE_KEY_FILE, "voltgate 1.0.0", exec);
    expect(exec.calls).toEqual([]);
    expect(() => verifyReleaseSignature(dirname(file), RELEASE_PUB)).not.toThrow();
    expect(isUnencrypted(RELEASE_KEY)).toBe(true);
  });

  it("überlässt minisign mit Passwort das Terminal, ohne Installation über Docker", async () => {
    const { key, file } = setup();
    const local = fakeExec({ minisign: () => "" });
    await signRelease(file, key, "voltgate 1.0.0", local);
    expect(local.calls.at(-1)).toMatchObject({
      kind: "interactive",
      args: ["-S", "-s", key, "-t", "voltgate 1.0.0", "-m", file],
    });
    const docker = fakeExec({ minisign: () => fail("nicht gefunden"), docker: () => "" });
    await signRelease(file, key, "voltgate 1.0.0", docker);
    expect(docker.calls.at(-1)).toMatchObject({ kind: "interactive", cmd: "docker" });
    expect(docker.calls.at(-1).args).toContain(`${dirname(key)}:/key:ro`);
    expect(existsSync(`${file}.minisig`)).toBe(false);
  });
});
