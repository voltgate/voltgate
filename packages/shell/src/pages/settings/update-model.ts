// Update-Karte ohne DOM: welche Rückmeldung unter den Versionen steht und ob „Nach Updates suchen“
// neben dem Knopf zum Aktualisieren erscheint
import type { PlatformInfo, UpdateStatusSchema } from "@voltgate/sdk/schema";

export const RUNNING: readonly UpdateStatusSchema["state"][] = [
  "downloading",
  "installing",
  "verifying",
];

/** Hier angefordertes Update; `id` fehlt, bis der Core die Anforderung angenommen hat */
export interface UpdateRequest {
  id: string | null;
  version: string;
}

/** Was die Karte seit dem Öffnen der Seite erlebt hat */
export interface UpdateSession {
  /** Eigene Anforderung, bis der Updater sie übernommen hat */
  requested: UpdateRequest | null;
  /** id des Updates, das die Karte angefordert oder laufen gesehen hat */
  observed: string | null;
  /** „Nach Updates suchen“ fand keine neuere Version */
  upToDate: boolean;
}

export type UpdateNote =
  | { kind: "problem"; status: UpdateStatusSchema }
  | { kind: "progress"; status: Pick<UpdateStatusSchema, "state" | "version"> }
  | { kind: "up-to-date" };

/** Der Status stammt noch vom letzten Update, der Updater hat die Anforderung nicht übernommen */
export function isPending(info: PlatformInfo, requested: UpdateRequest | null): boolean {
  return requested !== null && (requested.id === null || info.update?.id !== requested.id);
}

/**
 * Eine offene Anforderung geht vor, der Stand des letzten Updates gilt dann nicht mehr. Fehlgeschlagen
 * und zurückgerollt bleiben sonst stehen, weil sie den Nutzer etwas angehen. „Aktualisiert auf …“ nur,
 * wenn die Karte das Update erlebt hat; nach dem nächsten Öffnen der Seite fehlt es.
 */
export function updateNote(info: PlatformInfo, session: UpdateSession): UpdateNote | null {
  const { requested, observed } = session;
  if (requested && isPending(info, requested))
    return { kind: "progress", status: { state: "downloading", version: requested.version } };
  const status = info.update;
  if (status?.state === "failed" || status?.state === "rolled-back")
    return { kind: "problem", status };
  if (session.upToDate) return { kind: "up-to-date" };
  if (!status || (status.state === "done" && status.id !== observed)) return null;
  return { kind: "progress", status };
}

/** Knopf „Auf … aktualisieren“ sichtbar; dann entfällt „Nach Updates suchen“ */
export function installOffered(info: PlatformInfo): boolean {
  return info.updateAvailable && info.latest !== null && info.canInstall;
}
