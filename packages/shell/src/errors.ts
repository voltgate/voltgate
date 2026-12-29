// Fehlertexte für die Anzeige, dieselbe Regel wie in den Views (`apiErrorText`)
import type { ErrorResponse } from "@voltgate/sdk/schema";
import { apiErrorText } from "@voltgate/sdk/view";
import type { FormErrors } from "@voltgate/ui";
import { ApiError } from "./api.js";
import { t } from "./store.js";

/** Text eines Fehlers der API oder aus einem Status-Objekt (`checkError`, `catalog.error` …) */
export const errorText = (err: unknown): string => apiErrorText(t, err);

/** Fehler einer Anfrage in der Form der Status-Objekte, für „Technische Details“ */
export function statusErrorOf(err: unknown): ErrorResponse | null {
  if (!(err instanceof ApiError)) return null;
  return { code: err.code, message: err.message, details: err.details };
}

/** Fehler je Feld bei `settings-invalid`, sonst `undefined` */
export function fieldErrorsOf(err: unknown): FormErrors | undefined {
  if (!(err instanceof ApiError) || err.code !== "settings-invalid") return undefined;
  return (err.details.fields ?? {}) as FormErrors;
}

export interface GuardOptions {
  /** Nach dem Setzen von `error`, z. B. neu laden oder Felder markieren */
  onError?: (err: unknown) => void;
}

/**
 * Fehlergrenze einer Karte: Meldung leeren, Aktion ausführen, Fehler als Text in `error`. Für Laden
 * und Zustände, bei denen der letzte Klick zählt
 */
export async function guarded(
  target: { error: string },
  action: () => Promise<void>,
  { onError }: GuardOptions = {},
): Promise<void> {
  try {
    target.error = "";
    await action();
  } catch (err) {
    target.error = errorText(err);
    onError?.(err);
  }
}

/**
 * `guarded` für einmalige Aktionen (anlegen, speichern, löschen, installieren …): solange eine Anfrage
 * läuft, sendet ein zweiter Klick nichts
 */
export async function guardedOnce(
  target: { error: string; busy: boolean },
  action: () => Promise<void>,
  options: GuardOptions = {},
): Promise<void> {
  if (target.busy) return;
  target.busy = true;
  try {
    await guarded(target, action, options);
  } finally {
    target.busy = false;
  }
}
