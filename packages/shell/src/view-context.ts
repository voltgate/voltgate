// `ViewContext` pro Addon: WS-Abos, API (eigene Routen relativ), Navigation, Texte, Sprache, Darstellung,
// Zeitzone, Hausname, Sitzung und Schaltrechte
import type { SettingValue } from "@voltgate/sdk/schema";
import type { Theme, ViewApiInit, ViewContext } from "@voltgate/sdk/view";
import type { ReactiveController, ReactiveControllerHost } from "lit";
import { canSetTargetId, canSwitchId, currentSession } from "./access.js";
import { api, type ApiInit } from "./api.js";
import { navigate } from "./router.js";
import { store, t } from "./store.js";
import { subscribe } from "./ws.js";

/** Ereignis an `window`, wenn die Darstellung wechselt (siehe preferences.ts) */
export const THEME_EVENT = "voltgate-theme";

const DARK = "(prefers-color-scheme: dark)";

export function currentTheme(): Theme {
  const chosen = document.documentElement.dataset.theme;
  if (chosen === "light" || chosen === "dark") return chosen;
  return window.matchMedia?.(DARK).matches ? "dark" : "light";
}

/** Zeitzone der Anlage aus `/system/info`; bis dahin die des Browsers */
export function timezone(): string {
  return store.info?.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
}

/** Name des Hauses aus `/system/info`, `null` ohne Namen oder bis zur Antwort */
export function houseName(): string | null {
  return store.info?.houseName ?? null;
}

/** `/…` geht direkt an den Core, sonst an die eigenen Routen des Addons */
export function apiPath(addon: string, path: string): string {
  return path.startsWith("/") ? path : `/api/v1/addons/${addon}/routes/${path}`;
}

/** Uploads gehen als `application/octet-stream`, wie sie der Core annimmt */
export function apiInit(init: ViewApiInit = {}): ApiInit {
  const { upload, ...rest } = init;
  return upload ? { ...rest, file: { data: upload, type: "application/octet-stream" } } : rest;
}

export function createViewContext(
  addon: string,
  settings: Record<string, SettingValue>,
): ViewContext {
  return {
    addon: { id: addon, settings },
    subscribe: (topic, filter, callback) => subscribe(topic, callback, filter),
    api: (path, init) => api(apiPath(addon, path), apiInit(init)),
    navigate,
    t: (key, params) => t(key, params),
    locale: () => store.i18n.locale,
    theme: currentTheme,
    timezone,
    houseName,
    onEnvChange: onEnvChange,
    session: currentSession,
    canSwitch: canSwitchId,
    canSetTarget: canSetTargetId,
  };
}

function onEnvChange(callback: () => void): () => void {
  const media = window.matchMedia?.(DARK);
  store.addEventListener("change", callback);
  window.addEventListener(THEME_EVENT, callback);
  media?.addEventListener("change", callback);
  return () => {
    store.removeEventListener("change", callback);
    window.removeEventListener(THEME_EVENT, callback);
    media?.removeEventListener("change", callback);
  };
}

/** Rendert Shell-Elemente neu, wenn Sprache oder Darstellung wechseln (wie `ctx.onEnvChange` der Views) */
export class EnvController implements ReactiveController {
  private stop: (() => void) | undefined;

  constructor(private readonly host: ReactiveControllerHost) {
    host.addController(this);
  }

  hostConnected(): void {
    this.stop = onEnvChange(() => this.host.requestUpdate());
  }

  hostDisconnected(): void {
    this.stop?.();
  }
}
