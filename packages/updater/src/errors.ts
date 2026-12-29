// Fehler des Updaters mit stabilem Code: Er steht in status.json, der Core gibt ihn weiter, und die Shell
// zeigt dazu `core.error.<code>` (→ ADR-021). Abruf und Signatur bringen ihre Codes aus dem SDK mit.
import { HttpError, errorMessage } from "@voltgate/sdk/internal";

export type UpdateErrorCode =
  | "update-outdated"
  | "update-unavailable"
  | "update-package-invalid"
  | "update-rollback-missing"
  | "update-install-failed"
  | "update-unhealthy"
  | "update-rollback-unhealthy"
  | "update-failed";

/** Der HTTP-Status bleibt ungenutzt: status.json trägt nur `code`, `message` und `details` */
export function updateError(
  code: UpdateErrorCode,
  message: string,
  details?: Record<string, unknown>,
): HttpError {
  return new HttpError(500, code, message, details);
}

/** Fehler ohne eigenen Code (dpkg, Dateisystem …) gelten als `update-failed` */
export function toUpdateError(err: unknown): HttpError {
  return err instanceof HttpError ? err : updateError("update-failed", errorMessage(err));
}
