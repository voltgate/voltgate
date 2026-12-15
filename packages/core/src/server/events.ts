// Themen für WebSocket-Abonnenten: Snapshot beim Abonnieren, danach Ereignisse (optional gefiltert)
export type TopicListener = (payload: unknown) => void;
export type TopicFilter = Record<string, unknown>;

export interface TopicOptions {
  /** Aktueller Stand für neue Abonnenten */
  snapshot?: (filter: TopicFilter) => unknown;
  /** Teil eines Ereignisses für einen Filter; `undefined` heißt „nichts senden“ */
  narrow?: (payload: unknown, filter: TopicFilter) => unknown;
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

  /** Meldet ein Thema an; ein Funktionsargument ist der Snapshot */
  register(name: string, options: TopicOptions | (() => unknown) = {}): void {
    const normalized = typeof options === "function" ? { snapshot: options } : options;
    const subscribers = this.topics.get(name)?.subscribers ?? new Set();
    this.topics.set(name, { options: normalized, subscribers });
  }

  has(name: string): boolean {
    return this.topics.has(name);
  }

  /** Abonniert; der Snapshot kommt sofort. Liefert die Abmeldung */
  subscribe(name: string, listener: TopicListener, filter: TopicFilter = {}): () => void {
    const topic = this.topics.get(name);
    if (!topic) throw new Error(`Unbekanntes Thema: ${name}`);
    const subscriber = { listener, filter };
    topic.subscribers.add(subscriber);
    if (topic.options.snapshot) listener(topic.options.snapshot(filter));
    return () => void topic.subscribers.delete(subscriber);
  }

  publish(name: string, payload: unknown): void {
    const topic = this.topics.get(name);
    for (const { listener, filter } of topic?.subscribers ?? []) {
      const narrowed = topic?.options.narrow ? topic.options.narrow(payload, filter) : payload;
      if (narrowed !== undefined) listener(narrowed);
    }
  }

  /** Gibt es Abonnenten? (spart das Zusammenstellen von Ereignissen) */
  hasSubscribers(name: string): boolean {
    return (this.topics.get(name)?.subscribers.size ?? 0) > 0;
  }
}
