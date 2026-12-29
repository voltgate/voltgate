import { describe, expect, it } from "vitest";
import { parseUpdateStatus, releaseBaseFor } from "../../src/internal/platform.js";

describe("releaseBaseFor", () => {
  it("leitet aus GitHub-Releases den Tag ohne v ab", () => {
    const url = "https://github.com/voltgate/voltgate/releases/latest/download";
    expect(releaseBaseFor(url, "0.5.0")).toBe(
      "https://github.com/voltgate/voltgate/releases/download/0.5.0",
    );
  });

  it("leitet für serve-release.mjs den Ordner der Version ab, auch mit Schrägstrich am Ende", () => {
    expect(releaseBaseFor("http://pi:8090/latest/", "1.2.0-rc.1")).toBe(
      "http://pi:8090/1.2.0-rc.1",
    );
  });

  it("lehnt eine releaseUrl ohne /latest ab", () => {
    expect(() => releaseBaseFor("https://example.org/releases", "0.5.0")).toThrow(
      "does not end with /latest",
    );
  });
});

describe("parseUpdateStatus", () => {
  const run = {
    ...{ id: "0123abcd", state: "rolled-back", version: "1.1.0", at: "2026-12-29T10:00:00.000Z" },
    message: "1.1.0 did not report healthy",
  };
  const parse = (fields: object) => parseUpdateStatus(JSON.stringify({ ...run, ...fields }));

  it("liest das alte Format ohne Code", () => {
    expect(parse({})).toEqual(run);
  });

  it("liest Code und Details", () => {
    const reason = { code: "update-unhealthy", details: { installed: "1.0.0" } };
    expect(parse(reason)).toEqual({ ...run, ...reason });
  });

  it("lässt Code und Details in unerwarteter Form weg", () => {
    expect(parse({ code: "Kein Code!", details: ["a"] })).toEqual(run);
    expect(parse({ code: 7, details: null })).toEqual(run);
  });

  it("liefert bei unlesbarem Inhalt null", () => {
    expect(parseUpdateStatus("{")).toBeNull();
    expect(parse({ state: "unbekannt" })).toBeNull();
  });
});
