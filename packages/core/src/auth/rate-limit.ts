// Sperre nach Fehlversuchen beim Login, je Schlüssel: Client-IP nach 5 Fehlern, Anmeldename
// (`login:<name>`) nach 20; dann 60 s, jeder weitere Fehler verdoppelt bis 15 min. Eine laufende
// Prüfung belegt je Schlüssel einen Platz, damit parallele Anfragen die Sperre nicht umgehen.
import type { Clock } from "@voltgate/sdk";
import { HttpError } from "@voltgate/sdk/internal";

export const MAX_FAILURES = 5;
/** Je Anmeldename: wer im LAN von mehreren Adressen rät, sperrt ihn erst spät */
export const MAX_LOGIN_FAILURES = 20;
export const BASE_LOCK_MS = 60_000;
export const MAX_LOCK_MS = 15 * 60_000;
/** Höchstens so viele Schlüssel; beim Überlauf fällt der mit dem ältesten Fehlversuch weg */
export const MAX_KEYS = 1000;
/** Nach einer Stunde ohne Fehlversuch beginnt die Zählung neu */
const RESET_AFTER_MS = 3600_000;
const LOGIN_PREFIX = "login:";

/** Schlüssel eines Anmeldenamens (unbekannte Namen zählen genauso) */
export function loginKey(login: string): string {
  return `${LOGIN_PREFIX}${login.trim().toLowerCase()}`;
}

interface Attempts {
  failures: number;
  locks: number;
  lockedUntil: number;
  lastFailure: number;
}

export class LoginRateLimiter {
  private readonly attempts = new Map<string, Attempts>();
  /** Laufende Prüfungen je Schlüssel */
  private readonly inFlight = new Map<string, number>();

  constructor(private readonly clock: Clock) {}

  /**
   * Belegt je Schlüssel einen Platz für eine Prüfung und liefert die Freigabe (wirkt einmal). Wirft 429
   * mit `retryAfter` [s], solange einer gesperrt ist, bzw. mit 1 s, wenn kein Platz frei ist. Einen
   * Fehlversuch vor der Freigabe melden (`recordFailure`).
   */
  reserve(keys: string[]): () => void {
    const remaining = Math.max(0, ...keys.map((key) => this.remaining(key)));
    if (remaining > 0) throw locked(Math.ceil(remaining / 1000));
    if (keys.some((key) => (this.inFlight.get(key) ?? 0) >= this.places(key))) throw locked(1);
    for (const key of keys) this.occupy(key, 1);
    let open = true;
    return () => {
      if (open) for (const key of keys) this.occupy(key, -1);
      open = false;
    };
  }

  recordFailure(keys: string[]): void {
    const now = this.clock.now();
    for (const key of keys) {
      const state = this.current(key, now);
      state.failures++;
      state.lastFailure = now;
      if (state.locks > 0 || state.failures >= thresholdOf(key)) {
        state.lockedUntil = now + Math.min(BASE_LOCK_MS * 2 ** state.locks, MAX_LOCK_MS);
        state.locks++;
      }
    }
  }

  recordSuccess(keys: string[]): void {
    for (const key of keys) this.attempts.delete(key);
  }

  /** Anzahl gemerkter Schlüssel (Tests) */
  get size(): number {
    return this.attempts.size;
  }

  /** Laufende Prüfungen (Tests) */
  get pending(): number {
    return this.inFlight.size;
  }

  /** Plätze: Fehlversuche bis zur Schwelle, nach der ersten Sperre einer */
  private places(key: string): number {
    const state = this.attempts.get(key);
    if (state && state.locks > 0) return 1;
    return thresholdOf(key) - (state?.failures ?? 0);
  }

  private occupy(key: string, change: 1 | -1): void {
    const count = (this.inFlight.get(key) ?? 0) + change;
    if (count > 0) this.inFlight.set(key, count);
    else this.inFlight.delete(key);
  }

  private remaining(key: string): number {
    const state = this.attempts.get(key);
    if (!state) return 0;
    const now = this.clock.now();
    if (expired(state, now)) this.attempts.delete(key);
    return state.lockedUntil - now;
  }

  private current(key: string, now: number): Attempts {
    const state = this.attempts.get(key);
    if (state && !expired(state, now)) return state;
    this.attempts.delete(key);
    this.makeRoom(now);
    const fresh: Attempts = { failures: 0, locks: 0, lockedUntil: 0, lastFailure: now };
    this.attempts.set(key, fresh);
    return fresh;
  }

  /** Abgelaufene Einträge entfernen; reicht das nicht, den mit dem ältesten Fehlversuch */
  private makeRoom(now: number): void {
    if (this.attempts.size < MAX_KEYS) return;
    for (const [key, state] of this.attempts) if (expired(state, now)) this.attempts.delete(key);
    if (this.attempts.size < MAX_KEYS) return;
    let oldest: [string, number] | undefined;
    for (const [key, state] of this.attempts) {
      if (!oldest || state.lastFailure < oldest[1]) oldest = [key, state.lastFailure];
    }
    if (oldest) this.attempts.delete(oldest[0]);
  }
}

function locked(retryAfter: number): HttpError {
  return new HttpError(429, "login-locked", "Too many failed logins", { retryAfter });
}

function thresholdOf(key: string): number {
  return key.startsWith(LOGIN_PREFIX) ? MAX_LOGIN_FAILURES : MAX_FAILURES;
}

/** Die Sperre (höchstens 15 min) ist immer vor einer Stunde ohne Fehlversuch vorbei */
function expired(state: Attempts, now: number): boolean {
  return now - state.lastFailure >= RESET_AFTER_MS && state.lockedUntil <= now;
}
