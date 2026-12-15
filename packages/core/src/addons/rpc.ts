// Core-Seite des Addon-RPC: Kanal mit Timeouts pro Methode und Handle eines laufenden Addons
import type { Clock } from "@voltgate/sdk";
import { RpcChannel, type RpcTransport } from "@voltgate/sdk/internal";
import { createInterface } from "node:readline";
import type { Readable } from "node:stream";
import type { CoreLogger } from "../logger.js";

/** Timeouts, die vom Standard (10 s) abweichen */
const METHOD_TIMEOUTS: Record<string, number> = { stop: 5_000 };

export interface RpcHandlers {
  onRequest: (method: string, params: unknown) => unknown;
  onEvent: (event: string, payload: unknown) => void;
  onPong: (seq: number) => void;
  onProblem: (message: string) => void;
}

export interface ExitInfo {
  /** Exit-Code; `null` bei Signal oder Terminate */
  code: number | null;
  /** Fehler des Workers bzw. letzte stderr-Zeilen des Sidecars */
  error?: string;
}

/** Laufender Worker oder Sidecar */
export interface AddonProcess {
  channel: RpcChannel;
  /** Wird genau einmal aufgerufen, wenn das Addon endet (auch nach `kill`) */
  onExit(listener: (info: ExitInfo) => void): void;
  /** Beendet hart (Worker: terminate, Sidecar: SIGTERM und nach 5 s SIGKILL) */
  kill(): Promise<void>;
}

export function createChannel(
  transport: RpcTransport,
  clock: Clock,
  handlers: RpcHandlers,
): RpcChannel {
  return new RpcChannel({ transport, clock, timeouts: METHOD_TIMEOUTS, ...handlers });
}

/** Sammelt Exit-Listener; spätere Listener erhalten das Ergebnis sofort */
export class ExitSignal {
  private info: ExitInfo | null = null;
  private readonly listeners: ((info: ExitInfo) => void)[] = [];

  add(listener: (info: ExitInfo) => void): void {
    if (this.info) listener(this.info);
    else this.listeners.push(listener);
  }

  fire(info: ExitInfo): void {
    if (this.info) return;
    this.info = info;
    for (const listener of this.listeners.splice(0)) listener(info);
  }

  get done(): boolean {
    return this.info !== null;
  }
}

/** Letzte Zeilen eines Streams (stderr) für Fehlermeldungen */
export class TailBuffer {
  private lines: string[] = [];

  constructor(private readonly max = 5) {}

  push(line: string): void {
    this.lines = [...this.lines, line].slice(-this.max);
  }

  text(): string | undefined {
    return this.lines.length > 0 ? this.lines.join("\n") : undefined;
  }
}

/** Ausgaben von `console.*` im Addon landen zeilenweise im Log (mit `addon=<id>`) */
export function forwardOutput(stream: Readable, write: (line: string) => void): void {
  createInterface({ input: stream }).on("line", (line) => {
    if (line.trim() !== "") write(line.slice(0, 2000));
  });
}

/** stderr-Zeile merken (für die Fehlermeldung) und als Warnung loggen */
export function warnLine(tail: TailBuffer, logger: CoreLogger, line: string): void {
  tail.push(line);
  logger.warn(line, { stream: "stderr" });
}
