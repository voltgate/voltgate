import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { packageRoots, thirdPartyNotices } from "../src/notices.js";

let dir: string;
beforeEach(() => (dir = mkdtempSync(join(tmpdir(), "voltgate-notices-"))));
afterEach(() => rmSync(dir, { recursive: true, force: true }));

/** Paket unter `node_modules`; liefert den Pfad einer gebündelten Datei darin */
function addPackage(path: string, pkg: object | null, license?: [file: string, text: string]) {
  const root = join(dir, "node_modules", path);
  mkdirSync(root, { recursive: true });
  if (pkg) writeFileSync(join(root, "package.json"), JSON.stringify(pkg));
  if (license) writeFileSync(join(root, license[0]), license[1]);
  return `node_modules/${path}/index.js`;
}

const notices = (inputs: string[]) => thirdPartyNotices("demo", inputs, dir);

describe("packageRoots", () => {
  it("nimmt das innerste Paket, auch mit Scope, jedes einmal", () => {
    const inputs = [
      "src/index.ts",
      "node_modules/a/index.js",
      "node_modules/a/lib/x.js",
      "node_modules/a/node_modules/@scope/b/dist/index.js",
      "../../node_modules/c/index.js",
    ];
    expect(packageRoots(inputs, "/work/addons/demo")).toEqual([
      "/work/addons/demo/node_modules/a",
      "/work/addons/demo/node_modules/a/node_modules/@scope/b",
      "/work/node_modules/c",
    ]);
  });
});

describe("thirdPartyNotices", () => {
  it("nennt Name, Version, Lizenz und Lizenztext je Paket", async () => {
    const text = await notices([
      addPackage("a", { name: "a", version: "1.0.0", license: "MIT" }, ["LICENSE", " Text A\n"]),
      addPackage(
        "a/node_modules/@scope/b",
        { name: "@scope/b", version: "2.0.0", license: "ISC" },
        ["licence.md", "Text B"],
      ),
    ]);
    expect(text).toContain("demo bundles the following packages.");
    expect(text).toContain("## a 1.0.0 (MIT)\n\nText A\n");
    expect(text).toContain("## @scope/b 2.0.0 (ISC)\n\nText B\n");
  });

  it("kennzeichnet Pakete ohne Lizenzdatei bzw. ohne Feld `license`", async () => {
    const text = await notices([
      addPackage("a", { name: "a", version: "1.0.0", license: "MIT" }),
      addPackage("b", { name: "b", version: "1.0.0", license: { type: "MIT" } }, ["COPYING", "B"]),
    ]);
    expect(text).toContain("## a 1.0.0 (MIT)\n\nNo license file in the package.\n");
    expect(text).toContain("## b 1.0.0 (see package)\n\nB\n");
  });

  it("übergeht Ordner ohne package.json; ohne Fremdpakete null", async () => {
    const broken = addPackage("broken", null);
    expect(await notices([broken])).toBeNull();
    expect(await notices(["src/index.ts"])).toBeNull();
    const text = await notices([broken, addPackage("a", { name: "a", version: "1.0.0" })]);
    expect(text?.match(/^## /gm)).toHaveLength(1);
  });
});
