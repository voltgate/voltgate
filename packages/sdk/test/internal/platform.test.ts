import { describe, expect, it } from "vitest";
import { releaseBaseFor } from "../../src/internal/platform.js";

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
      "endet nicht auf /latest",
    );
  });
});
