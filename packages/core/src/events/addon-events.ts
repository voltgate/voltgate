// Ereignisse an Addons: Abonnements pro Addon (`events.subscribe`), eigene Ereignisse (`events.emit`)
import { errorMessage, eventMatches, HttpError } from "@voltgate/sdk/internal";
import type { EventEmit, VoltgateEvent } from "@voltgate/sdk/schema";
import type { AddonHost } from "../addons/worker-host.js";
import type { CoreLogger } from "../logger.js";
import type { EventBus } from "./bus.js";

export class AddonEventRouter {
  private readonly patterns = new Map<string, string[]>();

  constructor(private readonly opts: { bus: EventBus; host: AddonHost; logger: CoreLogger }) {
    opts.bus.on((event) => this.deliver(event));
    // Ein neu gestartetes Addon abonniert in `start` erneut
    opts.host.listen({
      status: (id, status) => status?.state !== "running" && this.patterns.delete(id),
    });
  }

  subscribe(addon: string, patterns: string[]): void {
    if (patterns.length === 0) this.patterns.delete(addon);
    else this.patterns.set(addon, [...new Set(patterns)]);
  }

  /** Eigenes Ereignis `<addon>.<name>`; der Text muss im Namensraum des Addons liegen */
  emit(addon: string, params: EventEmit): void {
    if (!params.text.key.startsWith(`${addon}.`)) {
      throw new HttpError(400, "event-invalid", `Text key must start with "${addon}."`);
    }
    this.opts.bus.emit(addon, `${addon}.${params.name}`, params.text, params.data ?? {});
  }

  private deliver(event: VoltgateEvent): void {
    for (const [addon, patterns] of this.patterns) {
      if (!patterns.some((pattern) => eventMatches(pattern, event.event))) continue;
      try {
        this.opts.host.notify(addon, "event", event);
      } catch (err) {
        this.opts.logger.warn("event not delivered", {
          ...{ addon, event: event.event, error: errorMessage(err) },
        });
      }
    }
  }
}
