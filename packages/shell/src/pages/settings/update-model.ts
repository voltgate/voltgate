// Update-Karte ohne DOM: welche Rückmeldung unter den Versionen steht und ob „Nach Updates suchen“
// neben dem Knopf zum Aktualisieren erscheint
import type { PlatformInfo, UpdateStatusSchema } from "@voltgate/sdk/schema";

export const RUNNING: readonly UpdateStatusSchema["state"][] = [
  "downloading",
  "installing",
  "verifying",
];

/** Was die Karte seit dem Öffnen der Seite erlebt hat */
export interface UpdateSession {
  /** Die Karte hat das Update angefordert oder laufen gesehen */
  observed: boolean;
  /** „Nach Updates suchen“ fand keine neuere Version */
  upToDate: boolean;
}

export type UpdateNote =
  | { kind: "problem"; status: UpdateStatusSchema }
  | { kind: "progress"; status: UpdateStatusSchema }
  | { kind: "up-to-date" };

/**
 * Fehlgeschlagen und zurückgerollt bleiben stehen, weil sie den Nutzer etwas angehen. „Aktualisiert auf …“
 * nur, wenn die Karte das Update erlebt hat; nach dem nächsten Öffnen der Seite fehlt es.
 */
export function updateNote(info: PlatformInfo, session: UpdateSession): UpdateNote | null {
  const status = info.update;
  if (status?.state === "failed" || status?.state === "rolled-back")
    return { kind: "problem", status };
  if (session.upToDate) return { kind: "up-to-date" };
  if (!status || (status.state === "done" && !session.observed)) return null;
  return { kind: "progress", status };
}

/** Knopf „Auf … aktualisieren“ sichtbar; dann entfällt „Nach Updates suchen“ */
export function installOffered(info: PlatformInfo): boolean {
  return info.updateAvailable && info.latest !== null && info.canInstall;
}
