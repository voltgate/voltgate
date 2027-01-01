import { describe, expect, it } from "vitest";
import { createTestLogger, flushPromises } from "../../src/testing/index.js";
import { changeLog } from "../../src/worker.js";
import { startedRuntime } from "./started-runtime.js";

describe("changeLog", () => {
  it("schreibt gleiche Felder nur einmal und geänderte erneut", () => {
    const { logger, lines } = createTestLogger();
    const changes = changeLog(logger);
    expect(changes.debug("plug status", { on: true, power: 5 })).toBe(true);
    expect(changes.debug("plug status", { on: true, power: 5 })).toBe(false);
    expect(changes.debug("plug status", { on: false, power: 0 })).toBe(true);
    expect(lines).toEqual([
      'level=debug msg="plug status" on=true power=5',
      'level=debug msg="plug status" on=false power=0',
    ]);
  });

  it("trennt gleiche Meldungen über key", () => {
    const { logger, lines } = createTestLogger();
    const changes = changeLog(logger);
    changes.debug("channel", { on: true }, { key: "a" });
    changes.debug("channel", { on: true }, { key: "b" });
    changes.debug("channel", { on: true }, { key: "a" });
    expect(lines).toHaveLength(2);
  });

  it("vergleicht mit state nur den Zustand, die Felder stehen in der Zeile", () => {
    const { logger, lines } = createTestLogger();
    const changes = changeLog(logger);
    changes.debug("standby", { suppressed: true, power: 1.8 }, { state: true });
    changes.debug("standby", { suppressed: true, power: 2.1 }, { state: true });
    changes.debug("standby", { suppressed: false, power: 40 }, { state: false });
    expect(lines).toEqual([
      "level=debug msg=standby suppressed=true power=1.8",
      "level=debug msg=standby suppressed=false power=40",
    ]);
  });

  it("kennt auch state undefined als Zustand", () => {
    const { logger, lines } = createTestLogger();
    const changes = changeLog(logger);
    changes.debug("value", { code: 1 }, { state: undefined });
    changes.debug("value", { code: 2 }, { state: undefined });
    expect(lines).toHaveLength(1);
  });

  it("berechnet Felder als Funktion nur für eine geschriebene Zeile", () => {
    const { logger, lines } = createTestLogger();
    const changes = changeLog(logger);
    let calls = 0;
    const fields = () => ({ values: `v${++calls}` });
    changes.debug("series", fields, { state: 1 });
    changes.debug("series", fields, { state: 1 });
    changes.debug("series", fields, { state: 2 });
    expect(calls).toBe(2);
    expect(lines).toEqual(["level=debug msg=series values=v1", "level=debug msg=series values=v2"]);
  });

  it("schreibt info und warn nur beim Wechsel", () => {
    const { logger, lines } = createTestLogger();
    const changes = changeLog(logger);
    changes.info("mode", { mode: "a" });
    changes.info("mode", { mode: "a" });
    changes.warn("limit", { over: true });
    changes.warn("limit", { over: true });
    expect(lines).toEqual(["level=info msg=mode mode=a", "level=warn msg=limit over=true"]);
  });

  it("merkt sich nichts, solange debug aus ist, und zeigt den Zustand nach dem Umschalten", async () => {
    const { logs, setLevel, ctx } = await startedRuntime("debug");
    const changes = changeLog(ctx.logger.child({ device: "d1" }));
    changes.debug("raw state", { car: 2 });
    await setLevel("info");
    expect(changes.debug("raw state", { car: 1 })).toBe(false);
    changes.debug("raw state", { car: 2 });
    await setLevel("debug");
    expect(changes.debug("raw state", { car: 2 })).toBe(true);
    changes.debug("raw state", { car: 2 });
    ctx.logger.info("end");
    await flushPromises();
    expect(logs).toEqual(["raw state", "raw state", "end"]);
  });
});
