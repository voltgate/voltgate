// Methoden, die Addons beim Core aufrufen: Standort (Koordinaten mit Berechtigung), Historie (lesen;
// Import mit Berechtigung), Ereignisse, Übersetzung
import { HttpError } from "@voltgate/sdk/internal";
import {
  ADDON_HISTORY_MAX_DAYS,
  type AddonHistoryQuery,
  type EventEmit,
  type HistoryImport,
  type Location,
  type Reason,
} from "@voltgate/sdk/schema";
import type { AddonEventRouter } from "../events/addon-events.js";
import type { HistoryService } from "../history/service.js";
import type { I18nRegistry } from "../i18n/registry.js";
import type { CoreLogger } from "../logger.js";
import type { SystemSettingsService } from "../settings/system-settings.js";
import type { AddonStore } from "./store.js";
import type { AddonHost } from "./worker-host.js";

const DAY_MS = 86_400_000;

export interface CoreMethodDeps {
  host: AddonHost;
  system: SystemSettingsService;
  history: HistoryService;
  router: AddonEventRouter;
  i18n: I18nRegistry;
  addons: { store: Pick<AddonStore, "get"> };
  logger: CoreLogger;
}

export function registerCoreMethods(deps: CoreMethodDeps): void {
  const { host, router } = deps;
  const withoutCoordinates = new Set<string>();
  host.handle("core.location", (addon) => locationOf(deps, addon, withoutCoordinates));
  host.handle("history.query", (_addon, params) => queryHistory(deps.history, params));
  host.handle("history.import", (addon, params) => {
    assertHistoryWrite(deps, addon);
    return deps.history.import(addon, params as HistoryImport);
  });
  host.handle("events.subscribe", (addon, params) => {
    router.subscribe(addon, (params as { patterns: string[] }).patterns);
    return {};
  });
  host.handle("events.emit", (addon, params) => (router.emit(addon, params as EventEmit), {}));
  host.handle("i18n.translate", (_addon, params) => {
    const { lang, texts } = params as { lang: string; texts: Reason[] };
    return { texts: texts.map((text) => deps.i18n.translate(lang, text.key, text.params)) };
  });
}

/** Schreiben nur mit `permissions.history: "write"` (beim Aktivieren bestätigt) */
function assertHistoryWrite(deps: CoreMethodDeps, addon: string): void {
  if (deps.addons.store.get(addon).manifest.permissions?.history === "write") return;
  throw new HttpError(
    403,
    "permission-denied",
    'history.import needs permissions.history "write"',
    {
      permission: "history",
    },
  );
}

/**
 * Breite und Länge nur mit `permissions.location: "read"`, die Zeitzone immer; die Log-Zeile ohne
 * Berechtigung höchstens einmal je Addon und Start (`notify` fragt nur nach der Zeitzone)
 */
function locationOf(deps: CoreMethodDeps, addon: string, logged: Set<string>): Location {
  const { latitude, longitude, timezone } = deps.system.get();
  if (deps.addons.store.get(addon).manifest.permissions?.location === "read") {
    return { lat: latitude ?? null, lon: longitude ?? null, timezone };
  }
  if (!logged.has(addon)) {
    logged.add(addon);
    deps.logger.debug("location without coordinates", {
      addon,
      reason: "permissions.location missing",
    });
  }
  return { lat: null, lon: null, timezone };
}

/** Nur aggregierte Reihen und höchstens 31 Tage, damit ein Addon den Core nicht ausbremst */
function queryHistory(history: HistoryService, params: unknown) {
  const query = params as AddonHistoryQuery;
  const span = query.to - query.from;
  if (span <= 0 || span > ADDON_HISTORY_MAX_DAYS * DAY_MS) {
    throw new HttpError(
      422,
      "invalid-range",
      `Range must be 1 ms to ${ADDON_HISTORY_MAX_DAYS} days`,
    );
  }
  return history.series(query);
}
