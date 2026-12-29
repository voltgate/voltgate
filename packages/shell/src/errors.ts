// Fehlertexte für die Anzeige, dieselbe Regel wie in den Views (`apiErrorText`)
import type { ErrorResponse } from "@voltgate/sdk/schema";
import { apiErrorText } from "@voltgate/sdk/view";
import { ApiError } from "./api.js";
import { t } from "./store.js";

/** Text eines Fehlers der API oder aus einem Status-Objekt (`checkError`, `catalog.error` …) */
export const errorText = (err: unknown): string => apiErrorText(t, err);

/** Fehler einer Anfrage in der Form der Status-Objekte, für „Technische Details“ */
export function statusErrorOf(err: unknown): ErrorResponse | null {
  if (!(err instanceof ApiError)) return null;
  return { code: err.code, message: err.message, details: err.details };
}

/** Fehlergrenze einer Karte: Meldung leeren, Aktion ausführen, Fehler als Text in `error` */
export async function guarded(
  target: { error: string },
  action: () => Promise<void>,
): Promise<void> {
  try {
    target.error = "";
    await action();
  } catch (err) {
    target.error = errorText(err);
  }
}

/** `guarded` für Formulare: solange eine Anfrage läuft, sendet ein zweites Absenden nichts */
export async function guardedOnce(
  target: { error: string; busy: boolean },
  action: () => Promise<void>,
): Promise<void> {
  if (target.busy) return;
  target.busy = true;
  await guarded(target, action);
  target.busy = false;
}
