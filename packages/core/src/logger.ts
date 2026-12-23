// logfmt-Logger des Cores: stdout/stderr (journald, mit Präfix der Priorität) plus Ringpuffer für die
// Systemseite
import type { LogFields, Logger } from "@voltgate/sdk";
import { formatLine, journalPrefix, type LogLineLevel } from "@voltgate/sdk/internal";
import { journalStreamOf } from "@voltgate/sdk/internal/node";

export type CoreLogLevel = "debug" | "info";

/** Level einer ausgegebenen Zeile */
export type OutputLevel = LogLineLevel;

/** Ziel der Zeilen; `level` z. B. für das Präfix von journald */
export interface LogSink {
  out(line: string, level: OutputLevel): void;
  err(line: string, level: OutputLevel): void;
}

export interface CoreLogger extends Logger {
  /** Folgt `setLevel` (gemeinsam für den Logger und alle `child`) */
  readonly isDebug: boolean;
  /** Level zur Laufzeit ändern (→ ADR-038); wirkt auf alle Logger derselben Wurzel */
  setLevel: (level: CoreLogLevel) => void;
  child: (fields: LogFields) => CoreLogger;
}

/** Änderbarer Zustand, den Wurzel und `child` teilen */
interface LevelState {
  debug: boolean;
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

/** Ziel einer Ausgabe, z. B. `process.stdout` */
interface Writable {
  write(text: string): unknown;
}

/**
 * Sink auf stdout/stderr; `journal`: vor jeder Zeile `<n>` mit der Priorität, damit
 * `journalctl -p warning` filtert (→ ADR-038). Ring und Test-Sinks bekommen kein Präfix.
 */
export function streamSink(
  journal: boolean,
  out: Writable = process.stdout,
  err: Writable = process.stderr,
): LogSink {
  const text = (line: string, level: OutputLevel) =>
    (journal ? journalPrefix(level) : "") + line + "\n";
  return {
    out: (line, level) => void out.write(text(line, level)),
    err: (line, level) => void err.write(text(line, level)),
  };
}

/** `debug` steht nur im Journal; der Ring der Systemseite bekommt Zeilen ab `info` */
export function createLogger(options: LoggerOptions = {}): CoreLogger {
  const sink = options.sink ?? streamSink(journalStreamOf());
  const ring = options.ring;
  const target: LogSink = {
    out: (line, level) => (sink.out(line, level), level !== "debug" && ring?.push(line)),
    err: (line, level) => (sink.err(line, level), ring?.push(line)),
  };
  const state = { debug: options.level === "debug" };
  return buildLogger(state, target, options.now, {});
}

function buildLogger(
  state: LevelState,
  sink: LogSink,
  now: (() => number) | undefined,
  base: LogFields,
): CoreLogger {
  const write = (target: "out" | "err", lvl: OutputLevel, msg: string, fields?: LogFields) =>
    sink[target](formatLine(lvl, msg, { ...base, ...fields }, now?.()), lvl);
  return {
    get isDebug() {
      return state.debug;
    },
    setLevel: (level) => void (state.debug = level === "debug"),
    debug: (msg, fields) => void (state.debug && write("out", "debug", msg, fields)),
    info: (msg, fields) => write("out", "info", msg, fields),
    warn: (msg, fields) => write("err", "warn", msg, fields),
    error: (msg, fields) => write("err", "error", msg, fields),
    child: (fields) => buildLogger(state, sink, now, { ...base, ...fields }),
  };
}

/** Logger ohne Ausgabe, z. B. für Tests */
export function silentLogger(): CoreLogger {
  return createLogger({ level: "debug", sink: { out: () => undefined, err: () => undefined } });
}
