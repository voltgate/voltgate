// Wörterbücher pro Namensraum und Sprachpakete; liefert pro Sprache ein zusammengeführtes Wörterbuch
import {
  flattenMessages,
  interpolate,
  localeChain,
  type MessageParams,
  type Messages,
} from "@voltgate/sdk/internal";
import { createHash } from "node:crypto";
import coreDe from "../../i18n/de.json" with { type: "json" };
import coreEn from "../../i18n/en.json" with { type: "json" };

export interface Dictionary {
  messages: Messages;
  etag: string;
}

/** Texte eines Sprachpakets für einen fremden Namensraum, z. B. `fr` für `core` */
export interface LocalePack {
  lang: string;
  namespace: string;
  messages: unknown;
}

export class I18nRegistry {
  /** Namensraum → Sprache → flache Texte */
  private readonly namespaces = new Map<string, Record<string, Messages>>();
  /** Quelle (Addon-id) → Sprache → flache Texte */
  private readonly packs = new Map<string, Record<string, Messages>>();

  constructor() {
    this.add("core", { de: coreDe, en: coreEn });
  }

  /** Texte eines Namensraums (`core`, `<addon-id>`); Eingaben dürfen verschachtelt sein */
  add(namespace: string, byLocale: Record<string, unknown>): void {
    const flat: Record<string, Messages> = {};
    for (const [lang, messages] of Object.entries(byLocale)) {
      flat[lang] = flattenMessages(messages, namespace);
    }
    this.namespaces.set(namespace, flat);
  }

  remove(namespace: string): void {
    this.namespaces.delete(namespace);
  }

  /** Sprachpakete einer Quelle; eigene Texte eines Namensraums haben Vorrang */
  setPacks(source: string, packs: LocalePack[]): void {
    const byLang: Record<string, Messages> = {};
    for (const pack of packs) {
      byLang[pack.lang] = {
        ...byLang[pack.lang],
        ...flattenMessages(pack.messages, pack.namespace),
      };
    }
    this.packs.set(source, byLang);
  }

  removePacks(source: string): void {
    this.packs.delete(source);
  }

  /** Alle Texte einer Sprache; ohne Fallback (den macht der Client) */
  dictionary(lang: string): Dictionary {
    const messages: Messages = {};
    for (const byLang of this.packs.values()) Object.assign(messages, byLang[lang]);
    for (const byLocale of this.namespaces.values()) Object.assign(messages, byLocale[lang]);
    const etag = `"${createHash("sha1").update(JSON.stringify(messages)).digest("base64url")}"`;
    return { messages, etag };
  }

  /** Text eines Schlüssels mit Fallback (Sprache → Basis → en → Schlüssel) */
  translate(lang: string, key: string, params: MessageParams = {}): string {
    for (const locale of localeChain(lang)) {
      const text = this.message(locale, key);
      if (text !== undefined) return interpolate(text, params, lang);
    }
    return key;
  }

  private message(lang: string, key: string): string | undefined {
    for (const byLocale of this.namespaces.values()) {
      const text = byLocale[lang]?.[key];
      if (text !== undefined) return text;
    }
    for (const byLang of this.packs.values()) {
      const text = byLang[lang]?.[key];
      if (text !== undefined) return text;
    }
    return undefined;
  }

  /** Sprachen mit mindestens einem Text */
  locales(): string[] {
    const langs = new Set<string>();
    for (const source of [...this.namespaces.values(), ...this.packs.values()]) {
      Object.keys(source).forEach((lang) => langs.add(lang));
    }
    return [...langs].sort();
  }
}
