// Runtime mit einem Kanal als Core, für Tests des Loggers im Worker
import { RpcChannel } from "../../src/internal/index.js";
import { FakeClock, flushPromises } from "../../src/testing/index.js";
import type { AddonContext } from "../../src/worker.js";
import { startRuntime } from "../../src/worker/runtime.js";

export interface LogEntry {
  level: string;
  msg: string;
  fields: Record<string, unknown>;
}

/** Startet die Runtime mit `logLevel`; gesammelt werden die Ereignisse `log` (`logs` = Meldungen) */
export async function startedRuntime(logLevel: "info" | "debug") {
  const clock = new FakeClock();
  const logs: string[] = [];
  const entries: LogEntry[] = [];
  let runtime: ((text: string) => void) | null = null;
  let addon: AddonContext | null = null;
  const core = new RpcChannel({
    clock,
    transport: { send: (text) => void queueMicrotask(() => runtime?.(text)) },
    onEvent: (event, payload) => {
      if (event !== "log") return;
      logs.push((payload as LogEntry).msg);
      entries.push(payload as LogEntry);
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
  const setLevel = async (level: "info" | "debug") => {
    core.emit("log.level", { level });
    await flushPromises();
  };
  return { core, logs, entries, setLevel, ctx: addon as unknown as AddonContext };
}
