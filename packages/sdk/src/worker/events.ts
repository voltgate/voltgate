// Ereignisse im Addon: Listener nach Muster, Abonnement im Core immer als Vereinigung aller Muster
import { errorMessage } from "../internal/errors.js";
import { eventMatches } from "../internal/events.js";
import type { RpcChannel } from "../internal/rpc-channel.js";
import type { Reason } from "../schema/control.js";
import type { VoltgateEvent } from "../schema/events.js";
import type { AddonEvents, EmitOptions, Logger } from "../worker.js";

type EventListener = (event: VoltgateEvent) => void | Promise<void>;

export class EventHub {
  readonly api: AddonEvents;
  private readonly listeners = new Set<{ pattern: string; listener: EventListener }>();

  constructor(
    private readonly channel: RpcChannel,
    private readonly logger: Logger,
  ) {
    this.api = {
      on: (pattern, listener) => this.on(pattern, listener),
      emit: (name, text, data, options) => this.emit(name, text, data, options),
    };
  }

  /** Ereignis vom Core an alle passenden Listener; Fehler eines Listeners werden geloggt */
  dispatch(event: VoltgateEvent): void {
    for (const { pattern, listener } of [...this.listeners]) {
      if (!eventMatches(pattern, event.event)) continue;
      Promise.resolve()
        .then(() => listener(event))
        .catch((err: unknown) => this.report("event listener failed", err, event.event));
    }
  }

  private on(pattern: string, listener: EventListener): () => void {
    const entry = { pattern, listener };
    this.listeners.add(entry);
    void this.sync();
    return () => {
      this.listeners.delete(entry);
      void this.sync();
    };
  }

  private async emit(
    name: string,
    text: Reason,
    data: Record<string, unknown> = {},
    { assets }: EmitOptions = {},
  ) {
    await this.channel.request("events.emit", { name, text, data, ...(assets && { assets }) });
  }

  /** Fehlergrenze: Abonnement im Core ersetzen */
  private async sync(): Promise<void> {
    const patterns = [...new Set([...this.listeners].map((entry) => entry.pattern))];
    try {
      await this.channel.request("events.subscribe", { patterns });
    } catch (err) {
      this.report("event subscription failed", err, patterns.join(","));
    }
  }

  private report(msg: string, err: unknown, event: string): void {
    this.logger.error(msg, { event, error: errorMessage(err) });
  }
}
