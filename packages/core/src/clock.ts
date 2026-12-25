// Echte Uhr des Cores mit Zeitraffer (`timeScale`); einzige Stelle mit Date.now und Timern
import type { Clock, TimerHandle } from "@voltgate/sdk";

/**
 * Uhr ab jetzt bzw. ab `startAt`; mit `timeScale` > 1 läuft die Zeit schneller (nur Entwicklung
 * und Tests). Ohne `startAt` springt `now()` beim Start nicht.
 */
export function createClock(timeScale = 1, startAt?: number): Clock {
  const realStart = Date.now();
  const origin = startAt ?? realStart;
  const scale = timeScale > 0 ? timeScale : 1;
  const toReal = (ms: number) => Math.max(0, ms / scale);
  return {
    timeScale: scale,
    now: () => origin + (Date.now() - realStart) * scale,
    setTimeout: (fn, ms) => handle(clearTimeout, setTimeout(fn, toReal(ms))),
    setInterval: (fn, ms) => handle(clearInterval, setInterval(fn, Math.max(1, toReal(ms)))),
  };
}

function handle<T>(clear: (timer: T) => void, timer: T): TimerHandle {
  // Timer halten den Prozess nicht am Leben; das Herunterfahren steuert main.ts
  (timer as { unref?: () => void }).unref?.();
  return { cancel: () => clear(timer) };
}

/**
 * `true`, wenn `promise` innerhalb von `ms` (Uhr) endet, erfüllt oder abgelehnt; der Timer wird
 * dann aufgehoben. Nach Ablauf `false`, das Promise läuft weiter.
 */
export function within(clock: Clock, promise: Promise<unknown>, ms: number): Promise<boolean> {
  return new Promise((resolve) => {
    const timer = clock.setTimeout(() => resolve(false), ms);
    const settled = () => {
      timer.cancel();
      resolve(true);
    };
    // Beide Zweige: eine Ablehnung zählt als Ende und bleibt nicht unbehandelt
    promise.then(settled, settled);
  });
}

/** `timeScale` gilt nur außerhalb von Produktion; sonst 1 */
export function effectiveTimeScale(configured: number | undefined, env = process.env): number {
  if (configured === undefined || env.NODE_ENV === "production") return 1;
  return configured;
}

/** Startzeit aus der Config; in Produktion ignoriert */
export function effectiveStartTime(configured: string | undefined, env = process.env) {
  if (configured === undefined || env.NODE_ENV === "production") return undefined;
  const ms = Date.parse(configured);
  return Number.isNaN(ms) ? undefined : ms;
}
