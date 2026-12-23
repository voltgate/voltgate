import { describe, expect, it } from "vitest";
import { createUpdaterLogger } from "../src/log.js";

describe("createUpdaterLogger", () => {
  it("im Journal mit Präfix der Priorität", () => {
    const lines: string[] = [];
    const logger = createUpdaterLogger((line) => lines.push(line), true);
    logger.info("update started", { version: "1.2.0" });
    logger.warn("rollback");
    logger.error("failed");
    expect(lines).toEqual([
      '<6>level=info msg="update started" version=1.2.0',
      "<4>level=warn msg=rollback",
      "<3>level=error msg=failed",
    ]);
  });

  it("ohne Journal-Stream bzw. mit eigenem Ziel ohne Präfix", () => {
    const lines: string[] = [];
    createUpdaterLogger((line) => lines.push(line)).info("x");
    createUpdaterLogger((line) => lines.push(line), false).warn("y");
    expect(lines).toEqual(["level=info msg=x", "level=warn msg=y"]);
  });
});
