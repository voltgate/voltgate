// WebSocket /api/v1/ws: `hello`, `subscribe`/`unsubscribe` und `event`; Auth wie bei REST. Die
// Anmeldung wird nur beim Upgrade geprüft: Sockets beendeter Sitzungen schließen mit 4401
import { HttpError, errorMessage } from "@voltgate/sdk/internal";
import { type Scope, WsClientMessage, type WsServerMessage } from "@voltgate/sdk/schema";
import type { FastifyRequest } from "fastify";
import { Value } from "typebox/value";
import type { WebSocket } from "ws";
import type { CoreContext } from "../context.js";
import { API_VERSION, VERSION } from "../version.js";
import type { TopicAccess } from "./events.js";
import { originMatches } from "./plugins/origin.js";
import type { App } from "./types.js";

/** Größte Nachricht eines Clients */
const MAX_CLIENT_MESSAGE = 16 * 1024;
/** Close-Code, wenn die Sitzung des Sockets beendet wurde (Abmelden, Passwort, Löschen) */
export const WS_SESSION_ENDED = 4401;

export function wsRoutes(app: App, ctx: CoreContext): void {
  const bySession = new Map<string, Set<WebSocket>>();
  ctx.auth.sessions.onEnded((hashes) => closeSessions(bySession, hashes));
  app.get(
    "/api/v1/ws",
    {
      websocket: true,
      config: { scope: "read" },
      schema: {
        tags: ["ws"],
        description: "WebSocket, Nachrichten siehe AsyncAPI (api/asyncapi.json)",
      },
      preHandler: async (request) => checkWsOrigin(request),
    },
    (socket, request) => {
      track(bySession, socket, request.auth.sessionId);
      handleConnection(ctx, socket, request.auth.scope);
    },
  );
}

/** Merkt sich den Socket unter dem Hash seiner Sitzung, bis er schließt */
function track(bySession: Map<string, Set<WebSocket>>, socket: WebSocket, hash: string | null) {
  if (!hash) return;
  const sockets = bySession.get(hash) ?? new Set<WebSocket>();
  sockets.add(socket);
  bySession.set(hash, sockets);
  socket.on("close", () => {
    sockets.delete(socket);
    if (sockets.size === 0) bySession.delete(hash);
  });
}

function closeSessions(bySession: Map<string, Set<WebSocket>>, hashes: string[]): void {
  for (const hash of hashes) {
    bySession.get(hash)?.forEach((socket) => socket.close(WS_SESSION_ENDED, "session ended"));
  }
}

/** Browser senden das Cookie auch bei fremden Seiten mit: dann muss die Origin passen */
function checkWsOrigin(request: FastifyRequest): void {
  if (request.auth.viaSession && !originMatches(request)) {
    throw new HttpError(403, "origin-mismatch", "Origin does not match host");
  }
}

/** `scope` gilt ab dem Upgrade; Themen mit eigener Stufe prüfen sie beim Abonnieren */
function handleConnection(ctx: CoreContext, socket: WebSocket, scope: Scope | null): void {
  const subscriptions = new Map<string, () => void>();
  const access: TopicAccess = { scope };
  const send = (message: WsServerMessage) => {
    if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(message));
  };
  send({ type: "hello", api: API_VERSION, version: VERSION });
  socket.on("message", (data, isBinary) => {
    try {
      handleMessage({ ctx, subscriptions, send, access }, parseMessage(data, isBinary));
    } catch (err) {
      send({ type: "error", code: errorCode(err), message: errorMessage(err) });
    }
  });
  socket.on("close", () => subscriptions.forEach((unsubscribe) => unsubscribe()));
}

function parseMessage(data: unknown, isBinary: boolean): WsClientMessage {
  const text = isBinary ? "" : String(data);
  if (text.length === 0 || text.length > MAX_CLIENT_MESSAGE) {
    throw new HttpError(400, "invalid-message", "Empty, binary or too large message");
  }
  const message: unknown = JSON.parse(text);
  if (!Value.Check(WsClientMessage, message)) {
    throw new HttpError(400, "invalid-message", "Unknown message or topic");
  }
  return message;
}

interface Connection {
  ctx: CoreContext;
  subscriptions: Map<string, () => void>;
  send: (message: WsServerMessage) => void;
  access: TopicAccess;
}

function handleMessage(connection: Connection, message: WsClientMessage): void {
  const { ctx, subscriptions, send, access } = connection;
  subscriptions.get(message.topic)?.();
  subscriptions.delete(message.topic);
  if (message.type === "unsubscribe") return;
  const unsubscribe = ctx.events.subscribe(
    message.topic,
    (payload) => send({ type: "event", topic: message.topic, payload } as WsServerMessage),
    message.filter,
    access,
  );
  subscriptions.set(message.topic, unsubscribe);
}

function errorCode(err: unknown): string {
  return err instanceof HttpError ? err.code : "invalid-message";
}
