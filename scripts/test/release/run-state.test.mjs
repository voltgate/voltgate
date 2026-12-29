import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  markPackageTests,
  packageTestsPassed,
  readDurations,
  saveDuration,
} from "../../lib/release/run-state.mjs";

let dir;
beforeEach(() => (dir = mkdtempSync(join(tmpdir(), "voltgate-release-state-"))));
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("Dauern", () => {
  it("merkt sich die letzte Dauer je Schritt, core und addons getrennt", () => {
    saveDuration(dir, "core", "lint", 21_000);
    saveDuration(dir, "core", "build", 7_000);
    saveDuration(dir, "core", "lint", 20_000);
    saveDuration(dir, "addons", "lint", 9_000);
    expect(readDurations(dir, "core")).toEqual({ lint: 20_000, build: 7_000 });
    expect(readDurations(dir, "addons")).toEqual({ lint: 9_000 });
  });

  it("liefert ohne, mit kaputter oder unsinniger Datei nichts (dann gelten die Startwerte)", () => {
    expect(readDurations(dir, "core")).toEqual({});
    const file = join(dir, "durations.json");
    for (const text of ["{kaputt", "null", '{"core":{"lint":"x","build":0}}']) {
      writeFileSync(file, text);
      expect(readDurations(dir, "core")).toEqual({});
    }
    saveDuration(dir, "core", "lint", 5);
    expect(readDurations(dir, "core")).toEqual({ lint: 5 });
  });
});

describe("test:package", () => {
  it("gilt nur für genau diese Pakete als bestanden", () => {
    expect(packageTestsPassed(dir, ["a", "b"])).toBe(false);
    markPackageTests(dir, ["a", "b"]);
    expect(packageTestsPassed(dir, ["b", "a"])).toBe(true);
    expect(packageTestsPassed(dir, ["a"])).toBe(false);
    expect(packageTestsPassed(dir, ["a", "c"])).toBe(false);
    writeFileSync(join(dir, "package-tests.json"), "{kaputt");
    expect(packageTestsPassed(dir, ["a", "b"])).toBe(false);
  });
});
