// WebSocket /api/v1/ws: ein Thema abonnieren; nach einem Abbruch neuer Versuch nach RETRY_MS. Schließt der
// Core den Socket, weil die Sitzung endete (4401), meldet `SESSION_ENDED_EVENT` das an die Shell
import type { WsFilter, WsServerMessage, WsTopic } from "@voltgate/sdk/schema";

const RETRY_MS = 3_000;
/** Close-Code des Cores für eine beendete Sitzung (Abmelden, Passwort, Benutzer gelöscht) */
const SESSION_ENDED = 4401;
/** Ereignis an `window`: Die Shell liest Systeminfo und Sitzung neu */
export const SESSION_ENDED_EVENT = "voltgate-session-ended";

export type TopicHandler = (payload: unknown) => void;

/** Ruft `action` bei Änderungen nach dem ersten Ereignis (Snapshot) eines Abos auf */
export function afterSnapshot(action: () => void): TopicHandler {
  let seen = false;
  return () => {
    if (seen) action();
    seen = true;
  };
}

/** Abonniert `topic` (bei `datapoints` mit Filter); der Rückgabewert beendet das Abo */
export function subscribe(topic: WsTopic, handler: TopicHandler, filter?: WsFilter): () => void {
  const subscription = new TopicSubscription(topic, handler, filter);
  return () => subscription.close();
}

class TopicSubscription {
  private socket: WebSocket | undefined;
  private retry: number | undefined;
  private closed = false;

  constructor(
    private readonly topic: WsTopic,
    private readonly handler: TopicHandler,
    private readonly filter: WsFilter | undefined,
  ) {
    this.open();
  }

  close(): void {
    this.closed = true;
    window.clearTimeout(this.retry);
    this.socket?.close();
  }

  private open(): void {
    const url = new URL("/api/v1/ws", location.href);
    url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
    const socket = new WebSocket(url);
    socket.addEventListener("open", () =>
      socket.send(JSON.stringify({ type: "subscribe", topic: this.topic, filter: this.filter })),
    );
    socket.addEventListener("message", (event: MessageEvent<string>) => this.receive(event.data));
    socket.addEventListener("close", (event) => {
      if (event.code === SESSION_ENDED) window.dispatchEvent(new Event(SESSION_ENDED_EVENT));
      this.reconnect();
    });
    this.socket = socket;
  }

  private receive(data: string): void {
    const message = JSON.parse(data) as WsServerMessage;
    if (message.type === "event" && message.topic === this.topic) this.handler(message.payload);
  }

  private reconnect(): void {
    if (!this.closed) this.retry = window.setTimeout(() => this.open(), RETRY_MS);
  }
}
