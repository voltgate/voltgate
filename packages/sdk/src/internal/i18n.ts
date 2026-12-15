// Auflösung von i18n-Schlüsseln mit Parametern; Fallback Benutzersprache → en → Schlüssel

/** Flaches Wörterbuch: voller Schlüssel (z. B. `core.reason.surplus`) → Text mit `{param}` */
export type Messages = Record<string, string>;

/** Wörterbücher pro Sprache, z. B. `{ de: {...}, en: {...} }` */
export type MessageCatalog = Record<string, Messages>;

export type MessageParams = Record<string, string | number | boolean | null | undefined>;

export const FALLBACK_LOCALE = "en";

/** Reihenfolge der Sprachen: `de-AT` → `de-AT`, `de`, `en` (ohne Doppelte) */
export function localeChain(locale: string): string[] {
  const base = locale.split("-")[0];
  return [...new Set([locale, base, FALLBACK_LOCALE])];
}

/** Liefert den Text zum Schlüssel; fehlt er in allen Sprachen, den Schlüssel selbst */
export function translate(
  catalog: MessageCatalog,
  locale: string,
  key: string,
  params: MessageParams = {},
): string {
  for (const lang of localeChain(locale)) {
    const text = catalog[lang]?.[key];
    if (text !== undefined) return interpolate(text, params);
  }
  return key;
}

/** Ersetzt `{name}` durch den Parameter; unbekannte Platzhalter bleiben stehen */
export function interpolate(text: string, params: MessageParams): string {
  return text.replace(/\{(\w+)\}/g, (match, name: string) => {
    const value = params[name];
    return value === undefined || value === null ? match : String(value);
  });
}

/** Macht aus verschachtelten Objekten flache Schlüssel mit Präfix (Namensraum) */
export function flattenMessages(input: unknown, prefix: string): Messages {
  const out: Messages = {};
  if (typeof input !== "object" || input === null) return out;
  for (const [key, value] of Object.entries(input)) {
    const full = prefix ? `${prefix}.${key}` : key;
    if (typeof value === "string") out[full] = value;
    else Object.assign(out, flattenMessages(value, full));
  }
  return out;
}
