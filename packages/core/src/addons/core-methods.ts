// Methoden, die Addons beim Core aufrufen: Standort, Historie, Ereignisse, Zustellung, Übersetzung.
// Nur das Protokoll; was ein Addon darf, entscheidet `AddonAccessService`
import type { AddonHistoryQuery, EventEmit, HistoryImport, Reason } from "@voltgate/sdk/schema";
import type { AddonEventRouter } from "../events/addon-events.js";
import type { I18nRegistry } from "../i18n/registry.js";
import type { NotificationService } from "../notifications/service.js";
import type { AddonAccessService } from "./addon-access.js";
import type { AddonHost } from "./worker-host.js";

export interface CoreMethodDeps {
  host: AddonHost;
  router: AddonEventRouter;
  i18n: I18nRegistry;
  access: AddonAccessService;
  notifications: Pick<NotificationService, "setChannels">;
}

/** Die Parameter sind schon gegen `RPC_METHODS` geprüft */
export function registerCoreMethods(deps: CoreMethodDeps): void {
  const { host, i18n, access } = deps;
  host.handle("core.location", (addon) => access.location(addon));
  host.handle("history.query", (_addon, params) =>
    access.queryHistory(params as AddonHistoryQuery),
  );
  host.handle("history.import", (addon, params) =>
    access.importHistory(addon, params as HistoryImport),
  );
  registerEventMethods(deps);
  host.handle("i18n.translate", (_addon, params) => {
    const { lang, texts } = params as { lang: string; texts: Reason[] };
    return { texts: texts.map((text) => i18n.translate(lang, text.key, text.params)) };
  });
}

/** Ereignisse abonnieren und senden, Zustellung von Benachrichtigungen melden */
function registerEventMethods({ host, router, notifications }: CoreMethodDeps): void {
  host.handle("events.subscribe", (addon, params) => {
    router.subscribe(addon, (params as { patterns: string[] }).patterns);
    return {};
  });
  host.handle("events.emit", (addon, params) => (router.emit(addon, params as EventEmit), {}));
  host.handle("notifications.status", (addon, params) => {
    notifications.setChannels(addon, (params as { channels: number }).channels);
    return {};
  });
}
