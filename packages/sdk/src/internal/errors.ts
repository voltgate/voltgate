// Fehler mit HTTP-Status für Core, Harness und Skripte

/** Fehler mit HTTP-Status und stabilem Code; beantwortet als `{ code, message, details }` */
export class HttpError extends Error {
  override name = "HttpError";

  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

/** Meldung eines beliebigen Fehlers für Logs und Antworten */
export function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/** Prüft auf ein einfaches Objekt (kein Array, nicht null) */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
