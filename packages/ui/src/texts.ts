// Texte der Bausteine selbst (z. B. Beschriftung des Knopfs Hell/Dunkel); die Shell setzt sie in ihrer Sprache
export interface UiTexts {
  /** Knopf Hell/Dunkel im mobilen Seitenkopf */
  themeToggle: string;
  /** Rückweg im Seitenkopf ohne eigene Beschriftung */
  back: string;
  /** Schließen eines Dialogs */
  close: string;
}

const texts: UiTexts = { themeToggle: "Light or dark", back: "Back", close: "Close" };

export function uiTexts(): Readonly<UiTexts> {
  return texts;
}

/** Setzt Texte der Bausteine, z. B. nach einem Sprachwechsel */
export function setUiTexts(change: Partial<UiTexts>): void {
  Object.assign(texts, change);
}
