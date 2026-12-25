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
    if (text !== undefined) return interpolate(text, params, locale);
  }
  return key;
}

/**
 * Ersetzt `{name}` durch den Parameter; unbekannte Platzhalter bleiben stehen. Mit `locale` stehen
 * Zahlen im Format der Sprache (`6,2` statt `6.2`), ohne Tausendertrenner und ohne Runden.
 */
export function interpolate(text: string, params: MessageParams, locale?: string): string {
  const format = locale === undefined ? String : numberFormat(locale);
  return text.replace(/\{(\w+)\}/g, (match, name: string) => {
    const value = params[name];
    if (value === undefined || value === null) return match;
    return typeof value === "number" ? format(value) : String(value);
  });
}

const formats = new Map<string, (value: number) => string>();
/** Obergrenze des Caches: Sprachkennungen können von Addons kommen */
const MAX_FORMATS = 32;

/** Zahlenformat je Sprache, einmal angelegt; unbekannte Sprachkennung → Format von `en` */
function numberFormat(locale: string): (value: number) => string {
  let format = formats.get(locale);
  if (!format) {
    if (formats.size >= MAX_FORMATS) formats.clear();
    const tag = supportedTag(locale) ?? FALLBACK_LOCALE;
    const intl = new Intl.NumberFormat(tag, { useGrouping: false, maximumFractionDigits: 20 });
    format = (value) => intl.format(value);
    formats.set(locale, format);
  }
  return format;
}

/** Unterstützte Sprachkennung oder `undefined`; eine ungültige Kennung (etwa von einem Addon) ist erwartet */
function supportedTag(locale: string): string | undefined {
  try {
    return Intl.NumberFormat.supportedLocalesOf(locale)[0];
  } catch (error) {
    if (error instanceof RangeError) return undefined;
    throw error;
  }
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
