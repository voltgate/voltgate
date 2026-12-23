// logfmt nach stdout (journald ergänzt die Zeit); im Journal mit Präfix der Priorität (→ ADR-038)
import type { LogFields, Logger } from "@voltgate/sdk";
import { formatLine, journalPrefix, type LogLineLevel } from "@voltgate/sdk/internal";
import { journalStreamOf } from "@voltgate/sdk/internal/node";

export type UpdaterLogger = Pick<Logger, "info" | "warn" | "error">;

const stdoutLine = (line: string) => void process.stdout.write(line + "\n");

/** `journal`: stdout ist der Journal-Stream des Dienstes, Zeilen bekommen `<n>` vorn */
export function createUpdaterLogger(
  write: (line: string) => void = stdoutLine,
  journal = write === stdoutLine && journalStreamOf(),
): UpdaterLogger {
  const at = (level: LogLineLevel) => (msg: string, fields?: LogFields) =>
    write((journal ? journalPrefix(level) : "") + formatLine(level, msg, fields));
  return { info: at("info"), warn: at("warn"), error: at("error") };
}
