import { describe, expect, it } from "vitest";
import {
  VERSION_PATTERN,
  compareVersions,
  isValidRange,
  satisfies,
} from "../../src/internal/semver.js";

describe("compareVersions", () => {
  it.each([
    ["1.10.0", "1.9.0"],
    ["2.0.0", "1.99.99"],
    ["1.0.1", "1.0.0"],
    ["1.0.0", "1.0.0-beta"],
    ["1.0.0-alpha.10", "1.0.0-alpha.2"],
    ["1.0.0-beta", "1.0.0-alpha"],
    ["1.0.0-alpha", "1.0.0-1"],
    ["1.0.0-alpha.1", "1.0.0-alpha"],
    ["1.0.0-rc.1", "1.0.0-beta.11"],
  ])("%s > %s", (newer, older) => {
    expect(compareVersions(newer, older)).toBe(1);
    expect(compareVersions(older, newer)).toBe(-1);
  });

  it("ist 0 bei gleichen Versionen", () => {
    expect(compareVersions("1.0.0-beta.7", "1.0.0-beta.7")).toBe(0);
  });
});

describe("VERSION_PATTERN", () => {
  it.each(["1.2.3", "2.2.0-rc.1", "0.0.1-alpha-2"])("akzeptiert %s", (version) => {
    expect(VERSION_PATTERN.test(version)).toBe(true);
  });

  it.each(["1.0", "v1.2.3", "1.2.3-", "1.2.3+build"])("lehnt %s ab", (version) => {
    expect(VERSION_PATTERN.test(version)).toBe(false);
  });
});

describe("satisfies", () => {
  it.each([
    ["1.2.3", "^1.0.0"],
    ["1.9.9", "^1.2"],
    ["1.2.9", "~1.2.3"],
    ["0.9.5", "^0.9.0"],
    ["0.0.3", "^0.0.3"],
    ["2.0.0", ">=1.0.0"],
    ["1.4.0", ">=1.0.0 <2.0.0"],
    ["3.1.0", "^1.0.0 || ^3.0.0"],
    ["1.2.0", "1.2"],
    ["1.2.3", "1.2.3"],
    ["5.0.0", "*"],
    ["1.0.0-beta.7", "^1.0.0-beta"],
    ["1.0.0", "^1.0.0-beta"],
    ["1.3.0", "^1.0.0-beta"],
    ["1.0.0-beta.2", ">=1.0.0-beta.1 <1.0.0"],
  ])("%s erfüllt %s", (version, range) => {
    expect(satisfies(version, range)).toBe(true);
  });

  it.each([
    ["2.0.0", "^1.0.0"],
    ["2.0.0-beta.1", "^1.0.0"],
    ["0.10.0", "^0.9.0"],
    ["0.0.4", "^0.0.3"],
    ["1.3.0", "~1.2.3"],
    ["0.9.9", ">=1.0.0"],
    ["2.0.0", "<2.0.0"],
    ["1.0.0-beta.1", "^1.0.0"],
    ["1.1.0-beta.1", "^1.0.0-beta"],
    ["1.0.0-alpha.1", "^1.0.0-beta"],
    ["1.0.0-beta.1", "*"],
    ["1.2", "^1.0.0"],
  ])("%s erfüllt %s nicht", (version, range) => {
    expect(satisfies(version, range)).toBe(false);
  });

  it("erkennt ungültige Bereiche", () => {
    expect(isValidRange("^1.0.0-beta")).toBe(true);
    expect(isValidRange(">=1.0 <2")).toBe(true);
    expect(isValidRange("^^1")).toBe(false);
    expect(isValidRange("latest")).toBe(false);
  });
});
