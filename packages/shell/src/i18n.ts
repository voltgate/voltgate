// Texte der Shell (gebündelt) und des Cores (/api/v1/i18n/<lang>); Fallback Sprache → en → Schlüssel
import {
  flattenMessages,
  type MessageCatalog,
  type MessageParams,
  translate,
} from "@voltgate/sdk/internal";
import shellDe from "../i18n/de.json";
import shellEn from "../i18n/en.json";
import { api } from "./api.js";

const SHELL: MessageCatalog = {
  de: flattenMessages(shellDe, "shell"),
  en: flattenMessages(shellEn, "shell"),
};
const LOCALE_KEY = "voltgate.locale";

/** Übersetzung wie `t` aus dem Store; reine Modelle bekommen sie als Parameter */
export type Translate = (key: string, params?: Record<string, string | number>) => string;

export class I18n {
  locale = "en";
  private catalog: MessageCatalog = { ...SHELL };

  /** Lädt die Wörterbücher der Sprache und von `en` (Fallback) */
  async load(locale: string): Promise<void> {
    const langs = [...new Set([locale, locale.split("-")[0], "en"])];
    const dicts = await Promise.all(
      langs.map((lang) => api<Record<string, string>>(`/api/v1/i18n/${lang}`)),
    );
    const catalog: MessageCatalog = {};
    langs.forEach((lang, i) => (catalog[lang] = { ...SHELL[lang], ...dicts[i] }));
    this.catalog = catalog;
    this.locale = locale;
    document.documentElement.lang = locale;
  }

  t = (key: string, params?: MessageParams): string =>
    translate(this.catalog, this.locale, key, params);
}

/** Gewählte Sprache oder die des Browsers (Basis, z. B. `de`) */
export function preferredLocale(): string {
  return localStorage.getItem(LOCALE_KEY) ?? navigator.language.split("-")[0] ?? "en";
}

export function storeLocale(locale: string): void {
  localStorage.setItem(LOCALE_KEY, locale);
}
