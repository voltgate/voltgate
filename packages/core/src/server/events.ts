// Themen für WebSocket-Abonnenten: Snapshot beim Abonnieren, danach Ereignisse (optional gefiltert).
// Ein Thema kann eine eigene Stufe verlangen; geprüft wird beim Abonnieren über den WebSocket
import { HttpError } from "@voltgate/sdk/internal";
import type { Scope } from "@voltgate/sdk/schema";
import { scopeAllows } from "../auth/scopes.js";
import { callListener } from "../listeners.js";
import type { CoreLogger } from "../logger.js";

export type TopicListener = (payload: unknown) => void;
export type TopicFilter = Record<string, unknown>;

export interface TopicOptions {
  /** Aktueller Stand für neue Abonnenten */
  snapshot?: (filter: TopicFilter) => unknown;
  /** Teil eines Ereignisses für einen Filter; `undefined` heißt „nichts senden“ */
  narrow?: (payload: unknown, filter: TopicFilter) => unknown;
  /** Stufe, die ein Abo über den WebSocket braucht (ohne Angabe: die des Sockets, `read`) */
  scope?: Scope;
}

/** Stufe des Abonnenten; `null` ohne Anmeldung und ohne „Lesen ohne Anmeldung“ */
export interface TopicAccess {
  scope: Scope | null;
}

interface Subscriber {
  listener: TopicListener;
  filter: TopicFilter;
}

interface Topic {
  options: TopicOptions;
  subscribers: Set<Subscriber>;
}

export class EventHub {
  private readonly topics = new Map<string, Topic>();

  constructor(private readonly logger: CoreLogger) {}

  /** Meldet ein Thema an; ein Funktionsargument ist der Snapshot */
  register(name: string, options: TopicOptions | (() => unknown) = {}): void {
    const normalized = typeof options === "function" ? { snapshot: options } : options;
    const subscribers = this.topics.get(name)?.subscribers ?? new Set();
    this.topics.set(name, { options: normalized, subscribers });
  }

  has(name: string): boolean {
    return this.topics.has(name);
  }

  /**
   * Abonniert; der Snapshot kommt sofort. Liefert die Abmeldung. Ohne `access` (Aufruf im Prozess)
   * keine Prüfung; mit `access` 403 `forbidden`, wenn die Stufe für das Thema nicht reicht
   */
  subscribe(
    name: string,
    listener: TopicListener,
    filter: TopicFilter = {},
    access?: TopicAccess,
  ): () => void {
    const topic = this.topics.get(name);
    if (!topic) throw new Error(`Unbekanntes Thema: ${name}`);
    if (access) assertAccess(name, topic.options, access);
    const subscriber = { listener, filter };
    topic.subscribers.add(subscriber);
    if (topic.options.snapshot) listener(topic.options.snapshot(filter));
    return () => void topic.subscribers.delete(subscriber);
  }

  /** Ein Fehler eines Abonnenten (auch beim Filtern) betrifft weder die übrigen noch den Aufrufer */
  publish(name: string, payload: unknown): void {
    const topic = this.topics.get(name);
    if (!topic) return;
    const { narrow } = topic.options;
    for (const { listener, filter } of topic.subscribers) {
      const send = () => {
        const narrowed = narrow ? narrow(payload, filter) : payload;
        if (narrowed !== undefined) listener(narrowed);
      };
      callListener(this.logger, "topic", send, { topic: name });
    }
  }

  /** Gibt es Abonnenten? (spart das Zusammenstellen von Ereignissen) */
  hasSubscribers(name: string): boolean {
    return (this.topics.get(name)?.subscribers.size ?? 0) > 0;
  }
}

function assertAccess(name: string, options: TopicOptions, access: TopicAccess): void {
  if (!options.scope || scopeAllows(access.scope, options.scope)) return;
  throw new HttpError(403, "forbidden", `Scope ${options.scope} required for topic ${name}`);
}
