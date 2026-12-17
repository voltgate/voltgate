// Fehlertexte für die Anzeige: Code → `core.error.<code>`, sonst die Meldung des Servers
import { ApiError } from "./api.js";
import { t } from "./store.js";

export function errorText(err: unknown): string {
  if (err instanceof ApiError) {
    const key = `core.error.${err.code}`;
    const text = t(key, err.details as Record<string, string | number>);
    return text === key ? err.message || err.code : text;
  }
  return err instanceof Error ? err.message : String(err);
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
