import { describe, expect, it } from "vitest";
import { createLogger, LogRing, streamSink } from "../src/logger.js";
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

describe("Log-Level zur Laufzeit", () => {
  it("setLevel wirkt auf Wurzel und child, auch auf vorher erzeugte", () => {
    const { out, logger } = capture();
    const child = logger.child({ addon: "x" });
    logger.debug("vorher");
    logger.setLevel("debug");
    expect(logger.isDebug).toBe(true);
    expect(child.isDebug).toBe(true);
    logger.debug("wurzel");
    child.debug("kind");
    child.setLevel("info");
    logger.debug("nachher");
    expect(out.map((l) => l.split("msg=")[1])).toEqual(["wurzel", "kind addon=x"]);
  });

  it("der Ring bekommt nur Zeilen ab info; der Sink alle mit Level", () => {
    const ring = new LogRing();
    const levels: string[] = [];
    const logger = createLogger({
      level: "debug",
      ring,
      sink: { out: (_l, level) => levels.push(level), err: (_l, level) => levels.push(level) },
    });
    logger.debug("d");
    logger.info("i");
    logger.warn("w");
    logger.error("e");
    expect(levels).toEqual(["debug", "info", "warn", "error"]);
    expect(ring.lines().map((l) => l.split("msg=")[1])).toEqual(["i", "w", "e"]);
  });

  it("die Fastify-Brücke folgt dem Level", () => {
    const { logger } = capture();
    const log = toFastifyLogger(logger);
    expect(log.level).toBe("info");
    logger.setLevel("debug");
    expect(log.level).toBe("debug");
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

describe("streamSink", () => {
  const streams = () => {
    const out: string[] = [];
    const err: string[] = [];
    const write = (target: string[]) => ({ write: (text: string) => target.push(text) });
    return { out, err, stdout: write(out), stderr: write(err) };
  };

  it("im Journal mit Präfix der Priorität je Level, der Ring ohne Präfix", () => {
    const { out, err, stdout, stderr } = streams();
    const ring = new LogRing();
    const sink = streamSink(true, stdout, stderr);
    const logger = createLogger({ level: "debug", sink, ring });
    logger.debug("d");
    logger.info("i");
    logger.warn("w");
    logger.error("e");
    expect(out).toEqual(["<7>level=debug msg=d\n", "<6>level=info msg=i\n"]);
    expect(err).toEqual(["<4>level=warn msg=w\n", "<3>level=error msg=e\n"]);
    expect(ring.lines()).toEqual(["level=info msg=i", "level=warn msg=w", "level=error msg=e"]);
  });

  it("ohne Journal-Stream ohne Präfix", () => {
    const { out, err, stdout, stderr } = streams();
    const logger = createLogger({ sink: streamSink(false, stdout, stderr) });
    logger.info("i");
    logger.warn("w");
    expect([...out, ...err]).toEqual(["level=info msg=i\n", "level=warn msg=w\n"]);
  });
});
