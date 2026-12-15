import { describe, expect, it } from "vitest";
import { createLogger, LogRing } from "../src/logger.js";
import { redactPath, toFastifyLogger } from "../src/server/fastify-logger.js";

function capture() {
  const out: string[] = [];
  const ring = new LogRing(3);
  const logger = createLogger({
    level: "info",
    now: () => Date.UTC(2026, 11, 20, 10),
    ring,
    sink: { out: (l) => out.push(l), err: (l) => out.push(l) },
  });
  return { out, ring, logger };
}

describe("createLogger", () => {
  it("schreibt logfmt mit Zeitstempel und Child-Feldern", () => {
    const { out, logger } = capture();
    logger.child({ addon: "tibber" }).info("addon worker started", { devices: 2 });
    logger.debug("unsichtbar");
    expect(out).toEqual([
      'ts=2026-12-20T10:00:00.000Z level=info msg="addon worker started" addon=tibber devices=2',
    ]);
  });

  it("hält im Ringpuffer nur die letzten Zeilen", () => {
    const { ring, logger } = capture();
    for (let i = 1; i <= 5; i++) logger.warn(`w${i}`);
    expect(ring.lines().map((l) => l.split("msg=")[1])).toEqual(["w3", "w4", "w5"]);
  });
});

describe("toFastifyLogger", () => {
  it("übersetzt pino-Aufrufe und schwärzt Query-Strings", () => {
    const { out, logger } = capture();
    const log = toFastifyLogger(logger);
    log.info({ req: { method: "GET", url: "/api/v1/x?token=abc" }, n: 1 }, "incoming");
    log.error({ err: new Error("boom") }, "failed");
    log.child({ reqId: "r1" }).warn("plain");
    expect(out[0]).toContain("msg=incoming method=GET path=/api/v1/x?*** n=1");
    expect(out[1]).toContain("msg=failed error=boom");
    expect(out[2]).toContain("msg=plain reqId=r1");
    expect(redactPath("/a")).toBe("/a");
  });
});
