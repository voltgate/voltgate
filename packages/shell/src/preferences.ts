// Sprache (alle Sprachen mit Texten im Core, auch aus Sprachpaketen), Darstellung
// (hell, dunkel, automatisch), eingeklappte Seitenleiste und eingeblendete „Technik“ im Gerätedetail
// pro Browser; die Auswahl zeigt „Mein Konto“
import type { LocaleList } from "@voltgate/sdk/schema";
import { api } from "./api.js";

const THEME_KEY = "voltgate.theme";
const SIDEBAR_KEY = "voltgate.sidebar";
export const TECHNIK_KEY = "voltgate.devices.technik";
export const THEMES = ["auto", "light", "dark"] as const;
export type Theme = (typeof THEMES)[number];
/** Mindestens die Sprachen der Shell, auch bevor die Liste geladen ist */
export const SHELL_LOCALES = ["de", "en"];

/** Name einer Sprache in ihr selbst, z. B. `fr` → „français“ */
export function localeName(locale: string): string {
  try {
    return new Intl.DisplayNames([locale], { type: "language" }).of(locale) ?? locale;
  } catch {
    // Unbekannter Sprachcode: Code anzeigen
    return locale;
  }
}

/** Setzt `data-theme` an `<html>`; `auto` folgt dem System */
export function applyTheme(theme = localStorage.getItem(THEME_KEY) ?? "auto"): void {
  if (theme === "auto") delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = theme;
  // Views erfahren es über `ctx.onEnvChange`
  window.dispatchEvent(new Event("voltgate-theme"));
}

/** Speichert die Darstellung im Browser und wendet sie an */
export function setTheme(theme: Theme): void {
  localStorage.setItem(THEME_KEY, theme);
  applyTheme(theme);
}

/** Seitenleiste eingeklappt (nur Symbole); gilt pro Browser */
export function sidebarCollapsed(): boolean {
  return localStorage.getItem(SIDEBAR_KEY) === "collapsed";
}

export function setSidebarCollapsed(collapsed: boolean): void {
  localStorage.setItem(SIDEBAR_KEY, collapsed ? "collapsed" : "expanded");
}

/** Bereich „Technik“ im Gerätedetail eingeblendet; Standard ausgeblendet, gilt pro Browser */
export function technikOpen(): boolean {
  return localStorage.getItem(TECHNIK_KEY) === "open";
}

export function setTechnikOpen(open: boolean): void {
  localStorage.setItem(TECHNIK_KEY, open ? "open" : "closed");
}

/** Sprachen mit Texten im Core (auch aus Sprachpaketen), mindestens die der Shell */
export async function loadLocales(): Promise<string[]> {
  const { locales } = await api<LocaleList>("/api/v1/i18n");
  return [...new Set([...SHELL_LOCALES, ...locales])].sort();
}

/** Gewählte Darstellung dieses Browsers */
export function themeSetting(): Theme {
  const stored = localStorage.getItem(THEME_KEY);
  return THEMES.find((theme) => theme === stored) ?? "auto";
}
