// AsyncAPI 3 des WebSockets /api/v1/ws, erzeugt aus den TypeBox-Schemas der Nachrichten
import { WS_MESSAGES } from "@voltgate/sdk/schema";
import type { TSchema } from "typebox";
import { API_VERSION } from "../version.js";

type MessageMap = Record<string, TSchema>;

export function asyncApiDocument(): Record<string, unknown> {
  const all = { ...WS_MESSAGES.send, ...WS_MESSAGES.receive };
  return {
    asyncapi: "3.0.0",
    info: { title: "voltgate WebSocket API", version: API_VERSION },
    defaultContentType: "application/json",
    channels: {
      ws: { address: "/api/v1/ws", messages: refs(all, "#/components/messages") },
    },
    operations: {
      send: operation("send", WS_MESSAGES.send),
      receive: operation("receive", WS_MESSAGES.receive),
    },
    components: { messages: messages(all) },
  };
}

function operation(action: "send" | "receive", map: MessageMap) {
  return {
    action,
    channel: { $ref: "#/channels/ws" },
    messages: refs(map, "#/channels/ws/messages"),
  };
}

function refs(map: MessageMap, base: string) {
  return Object.keys(map).map((name) => ({ $ref: `${base}/${name}` }));
}

function messages(map: MessageMap) {
  return Object.fromEntries(
    Object.entries(map).map(([name, schema]) => [name, { name, payload: plain(schema) }]),
  );
}

/** TypeBox-Schema als reines JSON (ohne Symbole) */
function plain(schema: TSchema): unknown {
  return JSON.parse(JSON.stringify(schema));
}
