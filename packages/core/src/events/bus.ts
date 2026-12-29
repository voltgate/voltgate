// Ereignisse für Addons (Benachrichtigungen): Core-Ereignisse und eigene Ereignisse der Addons
import type { Clock } from "@voltgate/sdk";
import type { Reason, VoltgateEvent } from "@voltgate/sdk/schema";
import { callListener } from "../listeners.js";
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
      callListener(this.opts.logger, "event", () => listener(voltgateEvent), { event });
    }
    return voltgateEvent;
  }
}
