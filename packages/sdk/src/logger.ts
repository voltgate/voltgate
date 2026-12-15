// Logger-Schnittstelle für Core und Addons (logfmt: ts=… level=info msg="…" key=value)

export type LogFields = Record<string, string | number | boolean | null | undefined>;

export type LogLevel = "trace" | "debug" | "info" | "warn" | "error" | "fatal";

export type LogMethod = (msg: string, fields?: LogFields) => void;

/** Methoden als Funktionswerte: sie dürfen ohne `this` weitergereicht werden */
export interface Logger {
  debug: LogMethod;
  info: LogMethod;
  warn: LogMethod;
  error: LogMethod;
  /** Logger, der `fields` jeder Zeile voranstellt, z. B. `{ addon: "tibber" }` */
  child: (fields: LogFields) => Logger;
}
