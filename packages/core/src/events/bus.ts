// Ereignisse für Addons (Benachrichtigungen): Core-Ereignisse und eigene Ereignisse der Addons
import type { Clock } from "@voltgate/sdk";
import { errorMessage } from "@voltgate/sdk/internal";
import type { Reason, VoltgateEvent } from "@voltgate/sdk/schema";
import type { CoreLogger } from "../logger.js";

type Listener = (event: VoltgateEvent) => void;

export class EventBus {
  private readonly listeners = new Set<Listener>();

  constructor(private readonly opts: { clock: Clock; logger: CoreLogger }) {}

  on(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }

  /** Meldet ein Ereignis an alle Listener; ein Fehler eines Listeners betrifft die anderen nicht */
  emit(
    source: string,
    event: string,
    text: Reason,
    data: Record<string, unknown> = {},
  ): VoltgateEvent {
    const voltgateEvent = { event, source, ts: this.opts.clock.now(), text, data };
    this.opts.logger.info("event", { event, source });
    for (const listener of [...this.listeners]) {
      try {
        listener(voltgateEvent);
      } catch (err) {
        this.opts.logger.warn("event listener failed", { event, error: errorMessage(err) });
      }
    }
    return voltgateEvent;
  }
}
