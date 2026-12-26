// Offene WebSockets nach ihrer Anmeldung: Endet die Sitzung, wird das Token widerrufen oder das Lesen
// ohne Anmeldung ausgeschaltet, schließen die betroffenen mit 4401 (→ ADR-020)
import type { WebSocket } from "ws";
import type { AuthService, RequestAuth } from "../auth/service.js";
import type { CoreLogger } from "../logger.js";

/** Close-Code, wenn die Anmeldung des Sockets nicht mehr gilt */
export const WS_SESSION_ENDED = 4401;

type Cause = "session ended" | "token revoked" | "public read off";

const ANONYMOUS_KEY = "anonymous";
const sessionKey = (hash: string) => `session:${hash}`;
const tokenKey = (id: number) => `token:${id}`;

function keyOf({ sessionId, tokenId }: Pick<RequestAuth, "sessionId" | "tokenId">): string {
  if (sessionId !== null) return sessionKey(sessionId);
  return tokenId === null ? ANONYMOUS_KEY : tokenKey(tokenId);
}

export class SocketRegistry {
  private readonly sockets = new Map<string, Set<WebSocket>>();

  constructor(private readonly logger: CoreLogger) {}

  /** Merkt sich den Socket unter seiner Anmeldung, bis er schließt */
  add(socket: WebSocket, auth: Pick<RequestAuth, "sessionId" | "tokenId">): void {
    const key = keyOf(auth);
    const sockets = this.sockets.get(key) ?? new Set<WebSocket>();
    sockets.add(socket);
    this.sockets.set(key, sockets);
    socket.on("close", () => {
      sockets.delete(socket);
      if (sockets.size === 0 && this.sockets.get(key) === sockets) this.sockets.delete(key);
    });
  }

  /** Schließt die Sockets der Schlüssel; die Schlüssel selbst stehen nicht im Log */
  close(keys: readonly string[], cause: Cause): void {
    const sockets = keys.flatMap((key) => [...(this.sockets.get(key) ?? [])]);
    if (sockets.length === 0) return;
    for (const socket of sockets) socket.close(WS_SESSION_ENDED, cause);
    this.logger.info("sockets closed", { cause, count: sockets.length });
  }

  /** Schließen bei Abmelden, Token-Widerruf und ausgeschaltetem Lesen ohne Anmeldung */
  follow(auth: Pick<AuthService, "sessions" | "tokens" | "onPublicReadOff">): void {
    auth.sessions.onEnded((hashes) => this.close(hashes.map(sessionKey), "session ended"));
    auth.tokens.onRevoked((ids) => this.close(ids.map(tokenKey), "token revoked"));
    auth.onPublicReadOff(() => this.close([ANONYMOUS_KEY], "public read off"));
  }
}
