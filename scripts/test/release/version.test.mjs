import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createExec } from "../../lib/release/exec.mjs";
import {
  bump,
  leftovers,
  parseAddonArgs,
  replaceVersion,
  setAddonVersion,
  setCoreVersion,
  versionPattern,
} from "../../lib/release/version.mjs";
import { cleanupRepos, fakeExec, tempRepo } from "./helpers.mjs";

afterEach(cleanupRepos);

describe("bump", () => {
  it("hebt je Stufe an und setzt die kleineren zurück", () => {
    expect(bump("1.4.2", "patch")).toBe("1.4.3");
    expect(bump("1.4.2", "minor")).toBe("1.5.0");
    expect(bump("1.4.2", "major")).toBe("2.0.0");
  });

  it("lehnt Vorabversionen und unbekannte Stufen ab", () => {
    expect(() => bump("1.0.0-beta.1", "patch")).toThrow("nicht X.Y.Z");
    expect(() => bump("1.0.0", "bug")).toThrow("Stufe bug");
  });
});

describe("replaceVersion", () => {
  it("ersetzt Version und ^-Bereiche auf @voltgate/*, sonst nichts", () => {
    const text = `{\n  "version": "0.10.2",\n  "dependencies": { "@voltgate/sdk": "^0.10.2", "x": "^0.10.2" }\n}\n`;
    expect(replaceVersion(text, "0.10.2", "0.11.0")).toBe(
      `{\n  "version": "0.11.0",\n  "dependencies": { "@voltgate/sdk": "^0.11.0", "x": "^0.10.2" }\n}\n`,
    );
  });
});

describe("setCoreVersion", () => {
  it("setzt Root und packages/* und erneuert den Lock", async () => {
    const { dir } = tempRepo({
      "package.json": { name: "voltgate", version: "0.10.2" },
      "packages/sdk/package.json": { name: "@voltgate/sdk", version: "0.10.2" },
      "packages/cli/package.json": {
        name: "@voltgate/cli",
        version: "0.10.2",
        dependencies: { "@voltgate/sdk": "^0.10.2" },
      },
    });
    const exec = fakeExec({ npm: () => "" });
    await setCoreVersion(exec, dir, "0.10.2", "0.10.3");
    expect(readFileSync(join(dir, "package.json"), "utf8")).toContain('"version": "0.10.3"');
    const cli = JSON.parse(readFileSync(join(dir, "packages/cli/package.json"), "utf8"));
    expect(cli).toMatchObject({ version: "0.10.3", dependencies: { "@voltgate/sdk": "^0.10.3" } });
    expect(exec.calls).toEqual([
      expect.objectContaining({
        cmd: "npm",
        args: expect.arrayContaining(["--package-lock-only"]),
      }),
    ]);
  });
});

describe("setAddonVersion", () => {
  it("setzt package.json und voltgate-addon.json", () => {
    const { dir } = tempRepo({
      "package.json": { name: "@voltgate/addon-x", version: "2.1.0" },
      "voltgate-addon.json": { id: "x", version: "2.1.0" },
    });
    setAddonVersion(dir, "2.1.0", "2.2.0");
    expect(readFileSync(join(dir, "voltgate-addon.json"), "utf8")).toContain('"version": "2.2.0"');
    expect(readFileSync(join(dir, "package.json"), "utf8")).toContain('"version": "2.2.0"');
  });

  it("bricht ab, wenn die alte Version nicht drinsteht", () => {
    const { dir } = tempRepo({
      "package.json": { version: "2.0.0" },
      "voltgate-addon.json": { version: "2.0.0" },
    });
    expect(() => setAddonVersion(dir, "2.1.0", "2.2.0")).toThrow("Version 2.1.0 nicht gefunden");
  });
});

describe("leftovers", () => {
  it("findet die alte Version außerhalb der Ausnahmen, nicht in den Testdaten von release", () => {
    const { dir } = tempRepo({
      "RELEASES.md": "## 0.10.2 (19.12.2026)\n",
      "ADR.md": "Die Abweichungen von Stand 0.10.2 sind behoben.\n",
      "package-lock.json": '{ "version": "0.10.2" }\n',
      "sbom.json": '{ "bom-ref": "x@0.10.2" }\n',
      "e2e/update.spec.ts": 'expect(x).toHaveText("0.10.2");\n',
      "api.ts": 'const API = "1.0.0-beta.43";\n',
      "scripts/test/release/core.test.mjs": 'const VERSION = "0.10.2";\n',
      "scripts/test/other.test.mjs": 'const VERSION = "0.10.2";\n',
    });
    expect(leftovers(createExec(), dir, "0.10.2")).toEqual([
      'e2e/update.spec.ts:1:expect(x).toHaveText("0.10.2");',
      'scripts/test/other.test.mjs:1:const VERSION = "0.10.2";',
    ]);
  });

  it("trifft 1.0.0 nicht in 1.0.0-beta.43, 11.0.0 oder 1.0.0.1", () => {
    const pattern = versionPattern("1.0.0");
    expect(pattern.test('"1.0.0-beta.43"')).toBe(false);
    expect(pattern.test("11.0.0")).toBe(false);
    expect(pattern.test("1.0.0.1")).toBe(false);
    expect(pattern.test('"1.0.0"')).toBe(true);
    const { dir } = tempRepo({ "a.ts": 'const API = "1.0.0-beta.43";\n' });
    expect(leftovers(createExec(), dir, "1.0.0")).toEqual([]);
  });

  it("liefert ohne Treffer eine leere Liste", () => {
    const { dir } = tempRepo({ "a.txt": "nichts\n" });
    expect(leftovers(createExec(), dir, "9.9.9")).toEqual([]);
  });
});

describe("parseAddonArgs", () => {
  const known = ["lg-ess", "tibber"];

  it("liest <id>:<stufe>", () => {
    expect(parseAddonArgs(["lg-ess:minor", "tibber:patch"], known)).toEqual([
      { id: "lg-ess", level: "minor" },
      { id: "tibber", level: "patch" },
    ]);
  });

  it("lehnt falsche Stufe, unbekannte und doppelte Ids ab", () => {
    expect(() => parseAddonArgs(["lg-ess"], known)).toThrow("erwartet <id>:<patch|minor|major>");
    expect(() => parseAddonArgs(["lg-ess:bug"], known)).toThrow("erwartet");
    expect(() => parseAddonArgs(["shelly:patch"], known)).toThrow("shelly: kein Addon");
    expect(() => parseAddonArgs(["tibber:patch", "tibber:minor"], known)).toThrow("doppelt");
  });
});
