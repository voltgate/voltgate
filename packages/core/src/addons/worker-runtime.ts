// Laufzeit `worker`: ein Worker-Thread pro Addon mit Speichergrenze, RPC über den MessagePort
import type { Clock } from "@voltgate/sdk";
import { ADDON_WORKER_DATA, errorMessage, type RpcChannel } from "@voltgate/sdk/internal";
import { join } from "node:path";
import { Worker } from "node:worker_threads";
import type { CoreLogger } from "../logger.js";
import {
  createChannel,
  ExitSignal,
  forwardOutput,
  TailBuffer,
  warnLine,
  type AddonProcess,
  type RpcHandlers,
} from "./rpc.js";
import type { InstalledAddon } from "./store.js";

/** Heap-Grenze eines Workers */
export const WORKER_HEAP_MB = 128;

export function spawnWorker(
  addon: InstalledAddon,
  clock: Clock,
  logger: CoreLogger,
  handlers: RpcHandlers,
): AddonProcess {
  const worker = new Worker(join(addon.dir, addon.manifest.worker ?? ""), {
    resourceLimits: { maxOldGenerationSizeMb: WORKER_HEAP_MB },
    workerData: ADDON_WORKER_DATA,
    stdout: true,
    stderr: true,
  });
  const channel = createChannel({ send: (text) => worker.postMessage(text) }, clock, handlers);
  const exit = new ExitSignal();
  watchWorker(worker, channel, exit, logger);
  return { channel, onExit: (listener) => exit.add(listener), kill: () => terminate(worker, exit) };
}

/** Nachrichten an den Kanal, Ausgaben ins Log, Ende als `ExitSignal` */
function watchWorker(
  worker: Worker,
  channel: RpcChannel,
  exit: ExitSignal,
  logger: CoreLogger,
): void {
  const stderr = new TailBuffer();
  let error: string | undefined;
  worker.on("message", (data) => channel.receive(String(data)));
  worker.on("error", (err) => (error = errorMessage(err)));
  worker.on("exit", (code) => {
    channel.close("worker exited");
    exit.fire({ code, error: error ?? stderr.text() });
  });
  forwardOutput(worker.stdout, (line) => logger.info(line, { stream: "stdout" }));
  forwardOutput(worker.stderr, (line) => warnLine(stderr, logger, line));
}

async function terminate(worker: Worker, exit: ExitSignal): Promise<void> {
  if (exit.done) return;
  await worker.terminate();
}
