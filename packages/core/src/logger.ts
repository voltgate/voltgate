// logfmt-Logger des Cores: stdout/stderr (journald) plus Ringpuffer für die Systemseite
import type { LogFields, Logger } from "@voltgate/sdk";
import { formatLine } from "@voltgate/sdk/internal";

export type CoreLogLevel = "debug" | "info";

export interface LogSink {
  out(line: string): void;
  err(line: string): void;
}

export interface CoreLogger extends Logger {
  readonly isDebug: boolean;
  child: (fields: LogFields) => CoreLogger;
}

/** Letzte Zeilen im RAM (Standard 2000) für `GET /api/v1/system/logs` */
export class LogRing {
  private buffer: string[] = [];

  constructor(private readonly capacity = 2000) {}

  push(line: string): void {
    this.buffer.push(line);
    if (this.buffer.length > this.capacity)
      this.buffer.splice(0, this.buffer.length - this.capacity);
  }

  lines(): string[] {
    return [...this.buffer];
  }
}

export interface LoggerOptions {
  level?: CoreLogLevel;
  /** Zeitquelle der Zeilen (Core-Uhr) */
  now?: () => number;
  sink?: LogSink;
  ring?: LogRing;
}

const processSink: LogSink = {
  out: (line) => void process.stdout.write(line + "\n"),
  err: (line) => void process.stderr.write(line + "\n"),
};

export function createLogger(options: LoggerOptions = {}): CoreLogger {
  const sink = options.sink ?? processSink;
  const ring = options.ring;
  const target: LogSink = {
    out: (line) => (sink.out(line), ring?.push(line)),
    err: (line) => (sink.err(line), ring?.push(line)),
  };
  return buildLogger(options.level === "debug", target, options.now, {});
}

function buildLogger(
  isDebug: boolean,
  sink: LogSink,
  now: (() => number) | undefined,
  base: LogFields,
): CoreLogger {
  const write = (target: "out" | "err", lvl: string, msg: string, fields?: LogFields) =>
    sink[target](formatLine(lvl, msg, { ...base, ...fields }, now?.()));
  return {
    isDebug,
    debug: (msg, fields) => void (isDebug && write("out", "debug", msg, fields)),
    info: (msg, fields) => write("out", "info", msg, fields),
    warn: (msg, fields) => write("err", "warn", msg, fields),
    error: (msg, fields) => write("err", "error", msg, fields),
    child: (fields) => buildLogger(isDebug, sink, now, { ...base, ...fields }),
  };
}

/** Logger ohne Ausgabe, z. B. für Tests */
export function silentLogger(): CoreLogger {
  return createLogger({ level: "debug", sink: { out: () => undefined, err: () => undefined } });
}
