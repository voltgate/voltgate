// Level-Zustand der RPC-Logger, ohne neues Feld am Typ `Logger` (nur für Helfer des SDK)
import type { Logger } from "../logger.js";

/** Änderbarer Level, den der Logger und alle `child` teilen */
export interface LogLevelState {
  debug: boolean;
}

const states = new WeakMap<Logger, LogLevelState>();

/** Merkt sich den Level-Zustand eines Loggers (Wurzel und jedes `child`) */
export function registerLogState(logger: Logger, state: LogLevelState): void {
  states.set(logger, state);
}

/**
 * Schreibt `logger.debug` gerade Zeilen? Unbekannte Logger (Tests, eigene Implementierungen)
 * gelten als debug aktiv.
 */
export function isDebugEnabled(logger: Logger): boolean {
  return states.get(logger)?.debug ?? true;
}
