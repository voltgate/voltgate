// Methoden, die Addons beim Core aufrufen: Standort, Historie, Ereignisse, Übersetzung. Nur das
// Protokoll; was ein Addon darf, entscheidet `AddonAccessService`
import type { AddonHistoryQuery, EventEmit, HistoryImport, Reason } from "@voltgate/sdk/schema";
import type { AddonEventRouter } from "../events/addon-events.js";
import type { I18nRegistry } from "../i18n/registry.js";
import type { AddonAccessService } from "./addon-access.js";
import type { AddonHost } from "./worker-host.js";

export interface CoreMethodDeps {
  host: AddonHost;
  router: AddonEventRouter;
  i18n: I18nRegistry;
  access: AddonAccessService;
}

/** Die Parameter sind schon gegen `RPC_METHODS` geprüft */
export function registerCoreMethods({ host, router, i18n, access }: CoreMethodDeps): void {
  host.handle("core.location", (addon) => access.location(addon));
  host.handle("history.query", (_addon, params) =>
    access.queryHistory(params as AddonHistoryQuery),
  );
  host.handle("history.import", (addon, params) =>
    access.importHistory(addon, params as HistoryImport),
  );
  host.handle("events.subscribe", (addon, params) => {
    router.subscribe(addon, (params as { patterns: string[] }).patterns);
    return {};
  });
  host.handle("events.emit", (addon, params) => (router.emit(addon, params as EventEmit), {}));
  host.handle("i18n.translate", (_addon, params) => {
    const { lang, texts } = params as { lang: string; texts: Reason[] };
    return { texts: texts.map((text) => i18n.translate(lang, text.key, text.params)) };
  });
}
