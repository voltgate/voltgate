// WebSocket /api/v1/ws mit wenigen Sockets: Browser bauen Verbindungen zum selben Host nacheinander
// auf, mit einem Socket je Abo öffneten die letzten auf der Übersicht erst nach Sekunden. Themen
// ohne Filter teilen sich deshalb einen Socket, `datapoints` hat je Filter einen eigenen (der Core
// führt je Socket ein Abo pro Thema). Gleiche Abos legt die Shell zusammen: ein Abo beim Core, das
// Ereignis geht an alle Handler; ein später hinzukommender Handler bekommt den bekannten Stand als
// Snapshot (bei `datapoints` die zusammengeführten Werte). Nach einem Abbruch neuer Versuch nach
// RETRY_MS. Schließt der Core den Socket, weil die Sitzung endete (4401), meldet
// `SESSION_ENDED_EVENT` das an die Shell.
import type { DatapointEntry, WsFilter, WsServerMessage, WsTopic } from "@voltgate/sdk/schema";

const RETRY_MS = 3_000;
/** Close-Code des Cores für eine beendete Sitzung (Abmelden, Passwort, Benutzer gelöscht) */
const SESSION_ENDED = 4401;
/** Ereignis an `window`: Die Shell liest Systeminfo und Sitzung neu */
export const SESSION_ENDED_EVENT = "voltgate-session-ended";
/** Socket der Themen ohne Filter */
const SHARED = "shared";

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
  const key = connectionKey(topic, filter);
  let connection = connections.get(key);
  if (!connection) {
    connection = new Connection(topic === "datapoints" ? filter : undefined, () =>
      connections.delete(key),
    );
    connections.set(key, connection);
  }
  return connection.add(topic, handler);
}

const connections = new Map<string, Connection>();

/** Socket eines Abos: Datenpunkte je Filter, alle übrigen Themen gemeinsam */
export function connectionKey(topic: WsTopic, filter?: WsFilter): string {
  if (topic !== "datapoints") return SHARED;
  return `datapoints:${JSON.stringify({ device: filter?.device, capability: filter?.capability })}`;
}

/** Zahl der offenen bzw. im Aufbau befindlichen Verbindungen (für Tests) */
export function connectionCount(): number {
  return connections.size;
}

type DatapointPayload = { datapoints?: DatapointEntry[] };

/** Datenpunkte zusammenführen: spätere Werte ersetzen frühere desselben Geräts, Capability und Schlüssels */
export function mergeDatapoints(previous: unknown, payload: unknown): DatapointPayload {
  const keyOf = (entry: DatapointEntry) => `${entry.device}/${entry.capability}/${entry.key}`;
  const merged = new Map<string, DatapointEntry>();
  for (const source of [previous, payload]) {
    for (const entry of (source as DatapointPayload | undefined)?.datapoints ?? []) {
      merged.set(keyOf(entry), entry);
    }
  }
  return { datapoints: [...merged.values()] };
}

/**
 * Stand für spätere Handler nach einem Ereignis: Datenpunkte zusammengeführt (der Snapshot ersetzt),
 * `favorites` ohne Inhalt wie der Snapshot des Cores, sonst das Ereignis selbst (voller Stand)
 */
function nextState(topic: WsTopic, state: unknown, payload: unknown, snapshot: boolean): unknown {
  if (topic === "favorites") return { user: null };
  return topic === "datapoints" && !snapshot ? mergeDatapoints(state, payload) : payload;
}

/** Ein Thema auf einem Socket: Handler und der bekannte Stand für spätere Handler */
class Channel {
  readonly handlers = new Set<TopicHandler>();
  /** Bis zum ersten Ereignis nach dem (Wieder-)Abonnieren ist der Stand veraltet */
  private awaiting = true;
  private state: unknown;

  constructor(private readonly topic: WsTopic) {}

  /** Abo gesendet bzw. Socket getrennt: das nächste Ereignis ist ein Snapshot */
  resubscribed(): void {
    this.awaiting = true;
  }

  receive(payload: unknown): void {
    this.state = nextState(this.topic, this.state, payload, this.awaiting);
    this.awaiting = false;
    for (const handler of [...this.handlers]) handler(payload);
  }

  /** Neuer Handler; liegt schon ein aktueller Stand vor, bekommt er ihn als Snapshot */
  join(handler: TopicHandler): void {
    this.handlers.add(handler);
    if (this.awaiting) return;
    const state = this.state;
    queueMicrotask(() => {
      if (this.handlers.has(handler)) handler(state);
    });
  }
}

/** Ein Socket mit seinen Themen; ohne Handler schließt er sich und meldet sich ab */
class Connection {
  private socket: WebSocket | undefined;
  private retry: number | undefined;
  private closed = false;
  private readonly channels = new Map<WsTopic, Channel>();

  constructor(
    private readonly filter: WsFilter | undefined,
    private readonly onIdle: () => void,
  ) {}

  add(topic: WsTopic, handler: TopicHandler): () => void {
    let channel = this.channels.get(topic);
    if (!channel) {
      channel = new Channel(topic);
      this.channels.set(topic, channel);
      this.subscribeTopic(topic, channel);
    }
    channel.join(handler);
    if (!this.socket && this.retry === undefined) this.open();
    return () => this.remove(topic, handler);
  }

  private remove(topic: WsTopic, handler: TopicHandler): void {
    const channel = this.channels.get(topic);
    if (!channel?.handlers.delete(handler) || channel.handlers.size > 0) return;
    this.channels.delete(topic);
    if (this.channels.size > 0) this.send({ type: "unsubscribe", topic });
    else this.close();
  }

  private close(): void {
    this.closed = true;
    window.clearTimeout(this.retry);
    this.socket?.close();
    this.onIdle();
  }

  private open(): void {
    this.retry = undefined;
    const url = new URL("/api/v1/ws", location.href);
    url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
    const socket = new WebSocket(url);
    socket.addEventListener("open", () =>
      this.channels.forEach((c, t) => this.subscribeTopic(t, c)),
    );
    socket.addEventListener("message", (event: MessageEvent<string>) => this.receive(event.data));
    socket.addEventListener("close", (event) => this.lost(event.code));
    this.socket = socket;
  }

  /** Abo senden, sobald der Socket offen ist; sonst holt `open` es nach */
  private subscribeTopic(topic: WsTopic, channel: Channel): void {
    channel.resubscribed();
    this.send({ type: "subscribe", topic, ...(this.filter ? { filter: this.filter } : {}) });
  }

  private send(message: object): void {
    const socket = this.socket;
    if (socket && socket.readyState === socket.OPEN) socket.send(JSON.stringify(message));
  }

  private receive(data: string): void {
    const message = JSON.parse(data) as WsServerMessage;
    if (message.type === "event") this.channels.get(message.topic)?.receive(message.payload);
  }

  /** Socket getrennt: Stände veralten, neuer Versuch nach RETRY_MS (außer nach `close`) */
  private lost(code: number): void {
    if (code === SESSION_ENDED) window.dispatchEvent(new Event(SESSION_ENDED_EVENT));
    this.socket = undefined;
    this.channels.forEach((channel) => channel.resubscribed());
    if (!this.closed) this.retry = window.setTimeout(() => this.open(), RETRY_MS);
  }
}
