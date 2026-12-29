import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { readSmallFile, writeAtomic } from "../../src/internal/node/fs.js";

let dir: string;
beforeEach(() => (dir = mkdtempSync(join(tmpdir(), "voltgate-fs-"))));
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const read = (name: string) => readFileSync(join(dir, name), "utf8");

describe("writeAtomic", () => {
  it("legt Ordner und Datei an und ersetzt sie", async () => {
    const nested = join(dir, "a", "b");
    await writeAtomic(nested, "x.json", "eins");
    await writeAtomic(nested, "x.json", "zwei");
    expect(read("a/b/x.json")).toBe("zwei");
    expect(readdirSync(nested)).toEqual(["x.json"]);
  });

  it("ersetzt einen Symlink, ohne sein Ziel zu ändern", async () => {
    writeFileSync(join(dir, "target"), "original");
    symlinkSync(join(dir, "target"), join(dir, "link"));
    await writeAtomic(dir, "link", "neu");
    expect(read("target")).toBe("original");
    expect(read("link")).toBe("neu");
    expect(statSync(join(dir, "link")).ino).not.toBe(statSync(join(dir, "target")).ino);
  });

  it("räumt die Temp-Datei nach einem Fehler weg und nennt das Ziel", async () => {
    // Ein Ordner lässt sich nicht durch eine Datei ersetzen
    mkdirSync(join(dir, "x", "voll"), { recursive: true });
    await expect(writeAtomic(dir, "x", "neu")).rejects.toThrow(`${join(dir, "x")} not written: `);
    expect(readdirSync(dir)).toEqual(["x"]);
  });
});

describe("readSmallFile", () => {
  it("liest bis zur Grenze, darüber ein Fehler", async () => {
    writeFileSync(join(dir, "x"), "12345");
    expect(await readSmallFile(join(dir, "x"), 5)).toBe("12345");
    await expect(readSmallFile(join(dir, "x"), 4)).rejects.toThrow("is larger than 4 bytes");
  });

  it("liefert null, wenn die Datei fehlt", async () => {
    expect(await readSmallFile(join(dir, "weg"), 10)).toBeNull();
  });

  it("folgt keinem Symlink und liest keinen Ordner", async () => {
    writeFileSync(join(dir, "secret"), "geheim");
    symlinkSync(join(dir, "secret"), join(dir, "link"));
    await expect(readSmallFile(join(dir, "link"), 100)).rejects.toThrow("not readable");
    await expect(readSmallFile(dir, 100)).rejects.toThrow("is not a regular file");
  });
});
