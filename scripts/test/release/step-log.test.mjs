import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createStepLog, parseProgress } from "../../lib/release/step-log.mjs";

let dir;
beforeEach(() => (dir = mkdtempSync(join(tmpdir(), "voltgate-release-log-"))));
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("parseProgress", () => {
  it("liest nur ganze Zeilen `::progress <fertig>/<gesamt>`", () => {
    expect(parseProgress("::progress 98/206")).toEqual({ done: 98, total: 206 });
    expect(parseProgress("Text ::progress 1/2")).toBeNull();
    expect(parseProgress("98/206")).toBeNull();
  });
});

describe("createStepLog", () => {
  it("schreibt je Schritt eine Datei ohne Farben und merkt sich die letzten 20 Zeilen", () => {
    const log = createStepLog(join(dir, "0.27.0"), (file) => file.slice(dir.length + 1));
    log.open("lint");
    log.line("\x1b[31mrot\x1b[39m");
    for (let i = 1; i <= 25; i += 1) log.line(`Zeile ${i}`);
    expect(log.tail().file).toBe("0.27.0/lint.log");
    expect(log.tail().lines).toHaveLength(20);
    expect(log.tail().lines.at(-1)).toBe("Zeile 25");
    const text = readFileSync(join(dir, "0.27.0/lint.log"), "utf8");
    expect(text.startsWith("rot\nZeile 1\n")).toBe(true);
  });

  it("beginnt die Datei bei jedem Lauf des Schritts neu; ohne Ausgabe gibt es keine", () => {
    const log = createStepLog(dir);
    log.open("lint");
    log.line("alt");
    log.open("lint");
    expect(existsSync(join(dir, "lint.log"))).toBe(false);
    expect(log.tail().lines).toEqual([]);
    log.line("neu");
    expect(readFileSync(join(dir, "lint.log"), "utf8")).toBe("neu\n");
  });
});
