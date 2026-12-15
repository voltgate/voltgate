// WebSocket /api/v1/ws: `hello`, `subscribe`/`unsubscribe` und `event`; Auth wie bei REST
import { HttpError, errorMessage } from "@voltgate/sdk/internal";
import { WsClientMessage, type WsServerMessage } from "@voltgate/sdk/schema";
import type { FastifyRequest } from "fastify";
import { Value } from "typebox/value";
import type { WebSocket } from "ws";
import type { CoreContext } from "../context.js";
import { API_VERSION, VERSION } from "../version.js";
import { originMatches } from "./plugins/origin.js";
import type { App } from "./types.js";

/** Größte Nachricht eines Clients */
const MAX_CLIENT_MESSAGE = 16 * 1024;

export function wsRoutes(app: App, ctx: CoreContext): void {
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
    (socket, _request) => handleConnection(ctx, socket),
  );
}

/** Browser senden das Cookie auch bei fremden Seiten mit: dann muss die Origin passen */
function checkWsOrigin(request: FastifyRequest): void {
  if (request.auth.viaSession && !originMatches(request)) {
    throw new HttpError(403, "origin-mismatch", "Origin does not match host");
  }
}

function handleConnection(ctx: CoreContext, socket: WebSocket): void {
  const subscriptions = new Map<string, () => void>();
  const send = (message: WsServerMessage) => {
    if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(message));
  };
  send({ type: "hello", api: API_VERSION, version: VERSION });
  socket.on("message", (data, isBinary) => {
    try {
      handleMessage(ctx, subscriptions, send, parseMessage(data, isBinary));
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

function handleMessage(
  ctx: CoreContext,
  subscriptions: Map<string, () => void>,
  send: (message: WsServerMessage) => void,
  message: WsClientMessage,
): void {
  subscriptions.get(message.topic)?.();
  subscriptions.delete(message.topic);
  if (message.type === "unsubscribe") return;
  const unsubscribe = ctx.events.subscribe(
    message.topic,
    (payload) => send({ type: "event", topic: message.topic, payload } as WsServerMessage),
    message.filter,
  );
  subscriptions.set(message.topic, unsubscribe);
}

function errorCode(err: unknown): string {
  return err instanceof HttpError ? err.code : "invalid-message";
}
