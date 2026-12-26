// Ein- und ausgeschaltete Reihen des Tagesdiagramms, gemerkt pro Browser. Gespeichert ist nur, was
// jemand selbst umgeschaltet hat; für alle anderen Reihen (auch neue Geräte) gilt der Standard.

export const SERIES_KEY = "voltgate.history.series";

/** Reihen-Id → sichtbar */
export type SeriesChoice = Readonly<Record<string, boolean>>;

/** Gespeicherte Auswahl; ohne oder mit unlesbarem Eintrag leer (Standard) */
export function loadSeriesChoice(): SeriesChoice {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(SERIES_KEY) ?? "{}");
    if (typeof stored !== "object" || stored === null) return {};
    return Object.fromEntries(
      Object.entries(stored).filter(([, visible]) => typeof visible === "boolean"),
    );
  } catch {
    // Beschädigter Eintrag: Standard zeigen, der nächste Klick überschreibt ihn
    return {};
  }
}

export function saveSeriesChoice(choice: SeriesChoice): void {
  localStorage.setItem(SERIES_KEY, JSON.stringify(choice));
}
