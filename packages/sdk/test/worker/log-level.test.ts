import { describe, expect, it } from "vitest";
import { RpcChannel } from "../../src/internal/index.js";
import { FakeClock, flushPromises } from "../../src/testing/index.js";
import type { AddonContext } from "../../src/worker.js";
import { startRuntime } from "../../src/worker/runtime.js";

/** Runtime mit einem Kanal als Core; gesammelt werden die Ereignisse `log` */
async function started(logLevel: "info" | "debug") {
  const clock = new FakeClock();
  const logs: string[] = [];
  let runtime: ((text: string) => void) | null = null;
  let addon: AddonContext | null = null;
  const core = new RpcChannel({
    clock,
    transport: { send: (text) => void queueMicrotask(() => runtime?.(text)) },
    onEvent: (event, payload) => {
      if (event === "log") logs.push((payload as { msg: string }).msg);
    },
  });
  const connection = {
    send: (text: string) => void queueMicrotask(() => core.receive(text)),
    onMessage: (listener: (text: string) => void) => void (runtime = listener),
    exit: () => undefined,
  };
  // Ohne `sync`: die Zeit bleibt beim Test
  const runtimeClock = Object.assign(Object.create(clock) as FakeClock, { sync: () => undefined });
  startRuntime({ start: (ctx) => void (addon = ctx) }, connection, runtimeClock);
  const clockInit = { now: clock.now(), timeScale: 1 };
  core.emit("init", {
    id: "x",
    version: "1.0.0",
    dataDir: "/d",
    settings: {},
    logLevel,
    clock: clockInit,
  });
  await flushPromises();
  return { core, logs, ctx: addon as unknown as AddonContext };
}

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
