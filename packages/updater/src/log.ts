// logfmt nach stdout (journald ergänzt die Zeit)
import type { LogFields, Logger } from "@voltgate/sdk";
import { formatLine } from "@voltgate/sdk/internal";

export type UpdaterLogger = Pick<Logger, "info" | "warn" | "error">;

export function createUpdaterLogger(
  write: (line: string) => void = (line) => void process.stdout.write(line + "\n"),
): UpdaterLogger {
  const at = (level: string) => (msg: string, fields?: LogFields) =>
    write(formatLine(level, msg, fields));
  return { info: at("info"), warn: at("warn"), error: at("error") };
}
