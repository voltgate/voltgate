// Fehlergrenze für Listener: Ein Fehler hält weder die übrigen Listener noch den Aufrufer auf und steht
// als `error "<name> listener failed"` im Log
import type { LogFields } from "@voltgate/sdk";
import { errorMessage, guarded, Listeners } from "@voltgate/sdk/internal";
import type { CoreLogger } from "./logger.js";

type ErrorLogger = Pick<CoreLogger, "error">;

/** Ein Aufruf mit Fehlergrenze, für Klassen mit eigener Verwaltung ihrer Listener */
export function callListener(
  logger: ErrorLogger,
  name: string,
  run: () => unknown,
  fields: LogFields = {},
): void {
  guarded(run, reporter(logger, name, fields));
}

/** Listener ohne weitere Felder im Log */
export function listenersOf<T = void>(logger: ErrorLogger, name: string): Listeners<T> {
  return new Listeners<T>(reporter(logger, name, {}));
}

function reporter(logger: ErrorLogger, name: string, fields: LogFields) {
  return (err: unknown) =>
    logger.error(`${name} listener failed`, { ...fields, error: errorMessage(err) });
}
