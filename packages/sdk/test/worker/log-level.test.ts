import { describe, expect, it } from "vitest";
import { flushPromises } from "../../src/testing/index.js";
import { startedRuntime as started } from "./started-runtime.js";

describe("Ereignis log.level", () => {
  it("schaltet debug für den Logger und seine child ein und wieder aus", async () => {
    const { core, logs, ctx } = await started("info");
    const child = ctx.logger.child({ part: "child" });
    ctx.logger.debug("hidden");
    core.emit("log.level", { level: "debug" });
    await flushPromises();
    ctx.logger.debug("root");
    child.debug("child");
    core.emit("log.level", { level: "info" });
    await flushPromises();
    child.debug("hidden again");
    ctx.logger.info("still info");
    await flushPromises();
    expect(logs).toEqual(["root", "child", "still info"]);
  });

  it("übernimmt debug aus init", async () => {
    const { logs, ctx } = await started("debug");
    ctx.logger.debug("from init");
    await flushPromises();
    expect(logs).toEqual(["from init"]);
  });
});
