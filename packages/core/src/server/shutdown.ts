// Herunterfahren des HTTP-Servers: WebSockets mit 1001 schließen und stumme Clients nach einer Frist
// trennen, damit `app.close()` nicht bis zu 30 s (`CLOSE_TIMEOUT` von ws) an ihnen hängt; `stopCore`
// wartet höchstens `HTTP_CLOSE_LIMIT_MS` auf den Server
import type { Clock, Logger } from "@voltgate/sdk";
import { errorMessage } from "@voltgate/sdk/internal";
import type { FastifyInstance } from "fastify";
import { within } from "../clock.js";

/** Frist für den Close-Frame der Clients (Echtzeit), danach `terminate()` */
export const WS_CLOSE_GRACE_MS = 1000;
/** Close-Code „going away“ beim Herunterfahren */
const WS_GOING_AWAY = 1001;

/** Was `waitForClose` von einem Socket braucht (ws, in Tests Attrappen) */
export interface ClosingSocket {
  readonly readyState: number;
  readonly CLOSED: number;
  once(event: "close", listener: () => void): unknown;
}

/** Wartet höchstens `ms` auf das `close` aller Sockets; liefert die danach noch offenen */
export async function waitForClose<T extends ClosingSocket>(
  sockets: readonly T[],
  ms: number,
  clock: Clock,
): Promise<T[]> {
  const open = () => sockets.filter((socket) => socket.readyState !== socket.CLOSED);
  const closed = open().map(
    (socket) => new Promise<void>((resolve) => socket.once("close", () => resolve())),
  );
  await within(clock, Promise.all(closed), ms);
  return open();
}

/**
 * Längste Wartezeit von `stopCore` auf `app.close()` (Echtzeit): Die Speicher gehen danach auf
 * `normal`, auch wenn der HTTP-Server hängt (→ ADR-015)
 */
export const HTTP_CLOSE_LIMIT_MS = 3000;

/** Was `closeHttp` vom Server braucht (Fastify, in Tests Attrappen) */
export interface ClosableServer {
  close(): PromiseLike<unknown>;
}

/**
 * `app.close()` mit Zeitlimit; wirft nie. Ein Fehler wird genau einmal geloggt, auch wenn er erst
 * nach dem Limit kommt; nach dem Limit läuft das Schließen im Hintergrund weiter.
 */
export async function closeHttp(app: ClosableServer, logger: Logger, clock: Clock): Promise<void> {
  const closing = Promise.resolve(app.close()).then(
    () => undefined,
    (err: unknown) => logger.warn("http close failed", { error: errorMessage(err) }),
  );
  if (!(await within(clock, closing, HTTP_CLOSE_LIMIT_MS)))
    logger.warn("http close slow", { limitMs: HTTP_CLOSE_LIMIT_MS });
}

/**
 * `preClose` für `@fastify/websocket`: alle Clients mit 1001 `shutdown` schließen, nach
 * `WS_CLOSE_GRACE_MS` übrige trennen, dann den WebSocket-Server schließen. Neue Upgrades weist das
 * Plugin vorher schon ab (`removeUpgradeListener`).
 */
export function closeSocketsOnShutdown(clock: Clock, logger: Logger) {
  return async function (this: FastifyInstance): Promise<void> {
    const wss = this.websocketServer;
    const sockets = [...wss.clients];
    sockets.forEach((socket) => socket.close(WS_GOING_AWAY, "shutdown"));
    const open = await waitForClose(sockets, WS_CLOSE_GRACE_MS, clock);
    open.forEach((socket) => socket.terminate());
    if (open.length > 0) logger.debug("websockets terminated", { count: open.length });
    wss.close();
  };
}
