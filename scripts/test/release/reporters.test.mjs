import { describe, expect, it } from "vitest";
import PlaywrightReporter from "../../lib/release/reporters/playwright.mjs";
import VitestReporter from "../../lib/release/reporters/vitest.mjs";

/** Reporter, der seine Zeilen in `lines` schreibt */
function create(Reporter) {
  const lines = [];
  return { reporter: new Reporter({ write: (text) => lines.push(text) }), lines };
}

describe("Reporter für ::progress", () => {
  it("Vitest zählt fertige Testdateien", () => {
    const { reporter, lines } = create(VitestReporter);
    reporter.onTestRunStart([{}, {}]);
    reporter.onTestModuleEnd({});
    reporter.onTestModuleEnd({});
    expect(lines).toEqual(["::progress 0/2\n", "::progress 1/2\n", "::progress 2/2\n"]);
  });

  it("Playwright zählt Tests, übersprungene mit, Wiederholungen nur einmal", () => {
    const { reporter, lines } = create(PlaywrightReporter);
    reporter.onBegin({}, { allTests: () => [{}, {}] });
    reporter.onTestEnd({ id: "a" }, { status: "failed" });
    reporter.onTestEnd({ id: "a" }, { status: "passed" });
    reporter.onTestEnd({ id: "b" }, { status: "skipped" });
    expect(lines.at(0)).toBe("::progress 0/2\n");
    expect(lines.at(-1)).toBe("::progress 2/2\n");
    expect(reporter.printsToStdio()).toBe(false);
  });
});
