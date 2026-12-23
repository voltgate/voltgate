// Zustände nur beim Wechsel loggen: eine Zeile je neuem Zustand statt einer je Abfrage
import type { LogFields, Logger } from "../logger.js";
import { isDebugEnabled } from "./log-state.js";

export interface ChangeOptions {
  /** Schlüssel des Zustands; ohne gilt `msg` (zwei Zustände mit gleicher Meldung brauchen einen) */
  key?: string;
  /**
   * Verglichener Zustand; ohne werden alle Felder verglichen. Damit steht ein Messwert in der Zeile,
   * ohne dass jede Änderung des Werts eine neue Zeile schreibt (z. B. `{ state: suppressed }`).
   */
  state?: unknown;
}

type ChangeMethod = (msg: string, fields?: LogFields, options?: ChangeOptions) => boolean;

/** Liefert `true`, wenn die Zeile geschrieben wurde */
export interface ChangeLog {
  debug: ChangeMethod;
  info: ChangeMethod;
  warn: ChangeMethod;
}

type ChangeLevel = keyof ChangeLog;

/**
 * Logger, der eine Zeile nur schreibt, wenn sich die Felder (bzw. `options.state`) gegenüber der
 * letzten Zeile desselben Schlüssels geändert haben. Solange `debug` am Logger aus ist, merkt sich
 * `debug` nichts: Nach dem Umschalten auf Debug erscheint der aktuelle Zustand beim nächsten Aufruf.
 * Für Fehler, die beginnen und enden, gibt es `failureLog`.
 */
export function changeLog(logger: Logger): ChangeLog {
  const last = new Map<string, string>();
  const method =
    (level: ChangeLevel): ChangeMethod =>
    (msg, fields = {}, options = {}) => {
      const key = options.key ?? msg;
      if (level === "debug" && !isDebugEnabled(logger)) {
        last.delete(key);
        return false;
      }
      // In einem Array, damit auch `undefined` einen Vergleichswert hat
      const value = JSON.stringify(["state" in options ? options.state : fields]);
      if (last.get(key) === value) return false;
      last.set(key, value);
      logger[level](msg, fields);
      return true;
    };
  return { debug: method("debug"), info: method("info"), warn: method("warn") };
}
