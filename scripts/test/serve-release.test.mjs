import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { latestVersion, resolveFile } from "../serve-release.mjs";

let root;
let dir;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "voltgate-serve-release-"));
  dir = join(root, "releases");
  for (const version of ["0.4.0", "0.5.0", "0.5.0-rc.1"]) {
    mkdirSync(join(dir, version), { recursive: true });
    writeFileSync(join(dir, version, "release.json"), version);
  }
  // Ordner mit v-Präfix (altes Layout) und eine Datei außerhalb von dir
  mkdirSync(join(dir, "v9.9.0"));
  writeFileSync(join(dir, "v9.9.0", "release.json"), "alt");
  writeFileSync(join(root, "secret.txt"), "geheim");
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

describe("serve-release", () => {
  it("nimmt als neueste Version nur Ordner ohne v-Präfix", () => {
    expect(latestVersion(dir)).toBe("0.5.0");
  });

  it("liefert Dateien unter /<version>/ und /latest/", () => {
    expect(resolveFile(dir, "/0.4.0/release.json")).toBe(join(dir, "0.4.0", "release.json"));
    expect(resolveFile(dir, "/latest/release.json")).toBe(join(dir, "0.5.0", "release.json"));
  });

  it("lehnt Pfade außerhalb der Versionsordner ab", () => {
    for (const path of [
      "/../secret.txt",
      "/./release.json",
      "/v9.9.0/release.json",
      "/0.4.0/../../secret.txt",
      "/0.4.0/.hidden",
      "/0.4.0",
    ]) {
      expect(resolveFile(dir, path), path).toBeNull();
    }
  });
});
