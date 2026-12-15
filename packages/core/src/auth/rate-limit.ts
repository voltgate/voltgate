// Sperre nach Fehlversuchen beim Login: 5 Fehler → 60 s, jeder weitere Fehler verdoppelt bis 15 min
import type { Clock } from "@voltgate/sdk";
import { HttpError } from "@voltgate/sdk/internal";

export const MAX_FAILURES = 5;
export const BASE_LOCK_MS = 60_000;
export const MAX_LOCK_MS = 15 * 60_000;
/** Nach einer Stunde ohne Fehlversuch beginnt die Zählung neu */
const RESET_AFTER_MS = 3600_000;

interface Attempts {
  failures: number;
  locks: number;
  lockedUntil: number;
  lastFailure: number;
}

export class LoginRateLimiter {
  private readonly attempts = new Map<string, Attempts>();

  constructor(private readonly clock: Clock) {}

  /** Wirft 429 mit `retryAfter` [s], solange `key` (Client-IP) gesperrt ist */
  check(key: string): void {
    const state = this.attempts.get(key);
    const remaining = state ? state.lockedUntil - this.clock.now() : 0;
    if (remaining > 0) {
      throw new HttpError(429, "login-locked", "Too many failed logins", {
        retryAfter: Math.ceil(remaining / 1000),
      });
    }
  }

  recordFailure(key: string): void {
    const now = this.clock.now();
    const state = this.current(key, now);
    state.failures++;
    state.lastFailure = now;
    if (state.locks > 0 || state.failures >= MAX_FAILURES) {
      state.lockedUntil = now + Math.min(BASE_LOCK_MS * 2 ** state.locks, MAX_LOCK_MS);
      state.locks++;
    }
  }

  recordSuccess(key: string): void {
    this.attempts.delete(key);
  }

  private current(key: string, now: number): Attempts {
    const state = this.attempts.get(key);
    if (state && now - state.lastFailure < RESET_AFTER_MS) return state;
    const fresh: Attempts = { failures: 0, locks: 0, lockedUntil: 0, lastFailure: now };
    this.attempts.set(key, fresh);
    return fresh;
  }
}
