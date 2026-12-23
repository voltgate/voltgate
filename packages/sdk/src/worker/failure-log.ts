// Beginn und Ende eines Fehlerzustands loggen: warn beim Beginn, info beim Ende
import type { LogFields, Logger } from "../logger.js";

export interface FailureLog {
  /**
   * Meldet einen Fehlschlag: beim Beginn `warn` mit `error = detail`, danach nur bei anderem
   * `detail` `debug` mit `repeated` (Zahl der Fehlschläge bisher), bei gleichem nichts. Liefert
   * `true` beim Beginn.
   */
  failed(detail: string, fields?: LogFields): boolean;
  /** Meldet Erfolg: nur nach einem Fehler `info` mit `failures`; liefert dann `true` */
  recovered(fields?: LogFields): boolean;
  /** Läuft gerade ein Fehlerzustand? */
  readonly failing: boolean;
}

/** Fehlerzustand mit den Meldungen `failedMsg` (Beginn, Folgefehler) und `recoveredMsg` (Ende) */
export function failureLog(logger: Logger, failedMsg: string, recoveredMsg: string): FailureLog {
  return new FailureTracker(logger, failedMsg, recoveredMsg);
}

class FailureTracker implements FailureLog {
  private failures = 0;
  private detail = "";

  constructor(
    private readonly logger: Logger,
    private readonly failedMsg: string,
    private readonly recoveredMsg: string,
  ) {}

  get failing(): boolean {
    return this.failures > 0;
  }

  failed(detail: string, fields: LogFields = {}): boolean {
    this.failures += 1;
    const changed = detail !== this.detail;
    this.detail = detail;
    if (this.failures === 1) {
      this.logger.warn(this.failedMsg, { error: detail, ...fields });
      return true;
    }
    if (changed)
      this.logger.debug(this.failedMsg, { error: detail, ...fields, repeated: this.failures });
    return false;
  }

  recovered(fields: LogFields = {}): boolean {
    if (!this.failing) return false;
    this.logger.info(this.recoveredMsg, { ...fields, failures: this.failures });
    this.failures = 0;
    this.detail = "";
    return true;
  }
}
