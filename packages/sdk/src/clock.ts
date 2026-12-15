// Uhr des Cores: alle Zeiten und Timer laufen darüber, damit `timeScale` und Tests sie steuern

/** Laufender Timer; `cancel()` ist idempotent */
export interface TimerHandle {
  cancel(): void;
}

export interface Clock {
  /** Aktuelle Zeit in ms seit Epoche (im Zeitraffer beschleunigt) */
  now(): number;
  /** Ruft `fn` nach `ms` Uhr-Zeit auf */
  setTimeout(fn: () => void, ms: number): TimerHandle;
  /** Ruft `fn` alle `ms` Uhr-Zeit auf */
  setInterval(fn: () => void, ms: number): TimerHandle;
  /** Faktor des Zeitraffers (1 = Echtzeit) */
  readonly timeScale: number;
}
