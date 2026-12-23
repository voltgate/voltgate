import { describe, expect, it } from "vitest";
import { escapeValue, formatLine, journalPrefix } from "../../src/internal/logfmt.js";
import { HttpError } from "../../src/internal/errors.js";

describe("formatLine", () => {
  it("schreibt ts, level, msg und Felder in Reihenfolge", () => {
    const ts = Date.UTC(2026, 11, 20, 10, 0, 0, 12);
    expect(formatLine("info", "voltgate started", { port: 80, x: undefined }, ts)).toBe(
      'ts=2026-12-20T10:00:00.012Z level=info msg="voltgate started" port=80',
    );
  });

  it("maskiert Sonderzeichen", () => {
    expect(escapeValue('a "b"\n')).toBe('"a \\"b\\"\\n"');
    expect(escapeValue("")).toBe('""');
    expect(escapeValue("plain")).toBe("plain");
  });
});

describe("HttpError", () => {
  it("trägt Status, Code und Details", () => {
    const err = new HttpError(409, "conflict", "belegt", { field: "id" });
    expect(err).toMatchObject({ status: 409, code: "conflict", details: { field: "id" } });
    expect(err.name).toBe("HttpError");
    expect(new HttpError(500, "x", "y").details).toEqual({});
  });
});

describe("journalPrefix", () => {
  it("syslog-Priorität je Level", () => {
    const levels = ["debug", "info", "warn", "error"] as const;
    expect(levels.map((level) => journalPrefix(level))).toEqual(["<7>", "<6>", "<4>", "<3>"]);
  });
});
