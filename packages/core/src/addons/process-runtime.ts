// Laufzeit `process`: Sidecar `process.bin[<os>-<arch>]`, RPC als JSON-Zeilen über stdin/stdout
import type { Clock } from "@voltgate/sdk";
import { errorMessage, type RpcChannel } from "@voltgate/sdk/internal";
import { spawn, type ChildProcess, type ChildProcessByStdio } from "node:child_process";
import type { Readable, Writable } from "node:stream";
import { join } from "node:path";
import { createInterface } from "node:readline";
import type { CoreLogger } from "../logger.js";
import { AddonError } from "./errors.js";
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

type Sidecar = ChildProcessByStdio<Writable, Readable, Readable>;

/** Zeit zwischen SIGTERM und SIGKILL */
export const KILL_GRACE_MS = 5_000;

export function currentPlatform(): string {
  return `${process.platform}-${process.arch}`;
}

export function spawnProcess(
  addon: InstalledAddon,
  clock: Clock,
  logger: CoreLogger,
  handlers: RpcHandlers,
): AddonProcess {
  const child = spawn(binaryOf(addon), [], {
    cwd: addon.dir,
    env: { PATH: process.env.PATH, VOLTGATE_RPC: "stdio" },
    stdio: ["pipe", "pipe", "pipe"],
  });
  const channel = createChannel({ send: (text) => writeLine(child, text) }, clock, handlers);
  const exit = new ExitSignal();
  watchChild(child, channel, exit, logger);
  return {
    channel,
    onExit: (listener) => exit.add(listener),
    kill: () => stopChild(child, exit, clock),
  };
}

/** stdout als RPC, stderr ins Log; Ende (auch ein gescheiterter Start) als `ExitSignal` */
function watchChild(child: Sidecar, channel: RpcChannel, exit: ExitSignal, logger: CoreLogger) {
  const stderr = new TailBuffer();
  const ended = (code: number | null) => {
    channel.close("sidecar exited");
    exit.fire({ code, error: stderr.text() });
  };
  wireStreams(child, channel, stderr, logger);
  // Ohne pid ist der Start gescheitert (z. B. ENOENT); `close` kommt dann nicht sicher
  const failed = (err: Error) => (stderr.push(errorMessage(err)), child.pid ?? ended(null));
  child.on("error", failed);
  child.on("close", ended);
}

function wireStreams(child: Sidecar, channel: RpcChannel, tail: TailBuffer, logger: CoreLogger) {
  child.stdin.on("error", (err) =>
    logger.debug("sidecar stdin closed", { error: errorMessage(err) }),
  );
  createInterface({ input: child.stdout }).on("line", (line) => channel.receive(line));
  forwardOutput(child.stderr, (line) => warnLine(tail, logger, line));
}

function binaryOf(addon: InstalledAddon): string {
  const platform = currentPlatform();
  const bin = addon.manifest.process?.bin[platform];
  if (!bin) {
    throw new AddonError(
      "platform-unsupported",
      `${addon.manifest.id} has no binary for ${platform}`,
      {
        platform,
      },
    );
  }
  return join(addon.dir, bin);
}

function writeLine(child: ChildProcess, text: string): void {
  if (child.stdin?.writable) child.stdin.write(`${text}\n`);
}

/** SIGTERM, nach `KILL_GRACE_MS` SIGKILL; erfüllt sich, wenn der Prozess beendet ist */
function stopChild(child: ChildProcess, exit: ExitSignal, clock: Clock): Promise<void> {
  return new Promise((resolve) => {
    exit.add(() => resolve());
    if (exit.done) return;
    const timer = clock.setTimeout(() => child.kill("SIGKILL"), KILL_GRACE_MS);
    exit.add(() => timer.cancel());
    child.kill("SIGTERM");
  });
}
