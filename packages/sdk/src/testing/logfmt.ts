// logfmt-Logger für Tests, Format wie im Core: level=info msg="…" key=value
import { formatLine } from "../internal/logfmt.js";
import type { LogFields, Logger } from "../logger.js";

export interface TestLogger {
  logger: Logger;
  /** Alle Zeilen in Reihenfolge, ohne Zeitstempel */
  lines: string[];
}

/** Logger, der jede Zeile in `lines` sammelt; `base` steht vor den Feldern jeder Zeile */
export function createTestLogger(base: LogFields = {}): TestLogger {
  const lines: string[] = [];
  return { lines, logger: buildLogger(lines, base) };
}

function buildLogger(lines: string[], base: LogFields): Logger {
  const write = (level: string) => (msg: string, fields?: LogFields) =>
    void lines.push(formatLine(level, msg, { ...base, ...fields }));
  return {
    debug: write("debug"),
    info: write("info"),
    warn: write("warn"),
    error: write("error"),
    child: (fields) => buildLogger(lines, { ...base, ...fields }),
  };
}
