// Ereignisse für Addons (Benachrichtigungen): Core-Ereignisse und eigene Ereignisse der Addons. Ob ein
// Ereignis zugestellt werden soll, entscheidet `NotificationService` beim Senden (`notify`)
import { errorMessage } from "@voltgate/sdk/internal";
import type { Clock } from "@voltgate/sdk";
import type { Reason, VoltgateEvent } from "@voltgate/sdk/schema";
import { callListener } from "../listeners.js";
import type { CoreLogger } from "../logger.js";

type Listener = (event: VoltgateEvent) => void;

/** Entscheidung nach den Regeln der Geräte; `undefined` = allgemeines Ereignis ohne Regel */
export type NotifyDecision = (event: string, assets: readonly string[]) => boolean | undefined;

export interface EventBusOptions {
  clock: Clock;
  logger: CoreLogger;
  decide?: NotifyDecision;
}

export class EventBus {
  private readonly listeners = new Set<Listener>();

  constructor(private readonly opts: EventBusOptions) {}

  on(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }

  /**
   * Meldet ein Ereignis an alle Listener; ein Fehler eines Listeners betrifft die anderen nicht.
   * `assets` sind die betroffenen Geräte
   */
  emit(
    source: string,
    event: string,
    text: Reason,
    data: Record<string, unknown> = {},
    assets: string[] = [],
  ): VoltgateEvent {
    const notify = this.decide(event, assets);
    const voltgateEvent = {
      ...{ event, source, ts: this.opts.clock.now(), text, data },
      ...(assets.length > 0 && { assets }),
      ...(notify !== undefined && { notify }),
    };
    this.opts.logger.info("event", { event, source });
    for (const listener of [...this.listeners]) {
      callListener(this.opts.logger, "event", () => listener(voltgateEvent), { event });
    }
    return voltgateEvent;
  }

  /** Scheitert die Entscheidung, wird zugestellt: lieber eine Meldung zu viel */
  private decide(event: string, assets: readonly string[]): boolean | undefined {
    try {
      return this.opts.decide?.(event, assets);
    } catch (err) {
      const error = errorMessage(err);
      this.opts.logger.warn("notification decision failed", { event, error });
      return true;
    }
  }
}
