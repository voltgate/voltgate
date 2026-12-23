import { describe, expect, it } from "vitest";
import { journalStreamOf, type FdStat } from "../../src/internal/node/journal-stream.js";

/** fd 1 und 2 mit festen dev/ino; andere Deskriptoren sind geschlossen */
const stats =
  (byFd: Record<number, [number | bigint, number | bigint]>): FdStat =>
  (fd) => {
    const entry = byFd[fd];
    if (!entry) throw new Error("EBADF");
    return { dev: entry[0], ino: entry[1] };
  };

describe("journalStreamOf", () => {
  it("true, wenn JOURNAL_STREAM zu stdout oder stderr passt (auch große Inode als bigint)", () => {
    const ino = 18_446_744_073_709_551_000n;
    const fstat = stats({ 1: [24n, ino], 2: [7, 99] });
    expect(journalStreamOf({ JOURNAL_STREAM: `24:${ino}` }, fstat)).toBe(true);
    expect(journalStreamOf({ JOURNAL_STREAM: "7:99" }, fstat)).toBe(true);
  });

  it("false bei vererbter Variable, die zu keinem Deskriptor passt (Kindprozess mit Pipe)", () => {
    const fstat = stats({ 1: [5, 1000], 2: [5, 1001] });
    expect(journalStreamOf({ JOURNAL_STREAM: "24:12345" }, fstat)).toBe(false);
  });

  it("false ohne bzw. mit ungültiger Variable und bei geschlossenen Deskriptoren", () => {
    const fstat = stats({ 1: [24, 12345] });
    expect(journalStreamOf({}, fstat)).toBe(false);
    expect(journalStreamOf({ JOURNAL_STREAM: "" }, fstat)).toBe(false);
    expect(journalStreamOf({ JOURNAL_STREAM: "24-12345" }, fstat)).toBe(false);
    expect(journalStreamOf({ JOURNAL_STREAM: "24:12345:1" }, fstat)).toBe(false);
    expect(journalStreamOf({ JOURNAL_STREAM: "24:9" }, stats({}))).toBe(false);
  });
});
