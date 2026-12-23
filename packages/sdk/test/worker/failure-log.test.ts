import { describe, expect, it } from "vitest";
import { createTestLogger } from "../../src/testing/index.js";
import { failureLog } from "../../src/worker.js";

function tracked() {
  const { logger, lines } = createTestLogger();
  return { lines, failures: failureLog(logger, "thing failed", "thing works again") };
}

describe("failureLog", () => {
  it("schreibt den Beginn als warn und gleiche Folgefehler nicht", () => {
    const { lines, failures } = tracked();
    expect(failures.failed("timeout", { host: "a" })).toBe(true);
    expect(failures.failed("timeout", { host: "a" })).toBe(false);
    expect(failures.failing).toBe(true);
    expect(lines).toEqual(['level=warn msg="thing failed" error=timeout host=a']);
  });

  it("schreibt Folgefehler mit anderer Meldung als debug mit repeated", () => {
    const { lines, failures } = tracked();
    failures.failed("timeout");
    failures.failed("timeout");
    expect(failures.failed("HTTP 401")).toBe(false);
    failures.failed("HTTP 401");
    expect(lines).toEqual([
      'level=warn msg="thing failed" error=timeout',
      'level=debug msg="thing failed" error="HTTP 401" repeated=3',
    ]);
  });

  it("schreibt recovered nur nach einem Fehler als info mit failures", () => {
    const { lines, failures } = tracked();
    expect(failures.recovered()).toBe(false);
    failures.failed("timeout");
    failures.failed("timeout");
    expect(failures.recovered({ ms: 20 })).toBe(true);
    expect(failures.recovered()).toBe(false);
    expect(failures.failing).toBe(false);
    expect(lines).toEqual([
      'level=warn msg="thing failed" error=timeout',
      'level=info msg="thing works again" ms=20 failures=2',
    ]);
  });

  it("beginnt einen zweiten Fehlerzustand wieder mit warn", () => {
    const { lines, failures } = tracked();
    failures.failed("timeout");
    failures.recovered();
    expect(failures.failed("timeout")).toBe(true);
    expect(lines.at(-1)).toBe('level=warn msg="thing failed" error=timeout');
  });
});
