import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createExec } from "../../lib/release/exec.mjs";
import { writeSbom } from "../../lib/release/sbom.mjs";
import { cleanupRepos, fakeExec, tempRepo } from "./helpers.mjs";

afterEach(cleanupRepos);

const root = { name: "voltgate", version: "0.10.3" };
const repo = () =>
  tempRepo({
    "package.json": root,
    "package-lock.json": { ...root, lockfileVersion: 3, packages: { "": root } },
  }).dir;

describe("writeSbom", () => {
  it("schreibt die SBOM der neuen Version aus dem Lock, mit dem echten npm", () => {
    const dir = repo();
    writeSbom(createExec(), dir, "0.10.3");
    const sbom = JSON.parse(readFileSync(join(dir, "sbom.json"), "utf8"));
    expect(sbom).toMatchObject({
      bomFormat: "CycloneDX",
      metadata: { component: { purl: "pkg:npm/voltgate@0.10.3", version: "0.10.3" } },
    });
  });

  it.each([
    ["alte Version", '{"metadata":{"component":{"version":"0.10.2"}}}', "0.10.2 statt 0.10.3"],
    ["ohne Version", "{}", "fehlt statt 0.10.3"],
    ["kein JSON", "npm warn", "kein JSON"],
  ])("bricht ab und schreibt nichts: %s", (_, out, message) => {
    const dir = repo();
    expect(() => writeSbom(fakeExec({ npm: () => out }), dir, "0.10.3")).toThrow(message);
    expect(existsSync(join(dir, "sbom.json"))).toBe(false);
  });
});
