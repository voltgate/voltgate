// Texte der Bausteine selbst (z. B. Beschriftung des Knopfs Hell/Dunkel); die Shell setzt sie in ihrer Sprache
export interface UiTexts {
  /** Knopf Hell/Dunkel im mobilen Seitenkopf */
  themeToggle: string;
  /** Rückweg im Seitenkopf ohne eigene Beschriftung */
  back: string;
  /** Schließen eines Dialogs */
  close: string;
  /** Knöpfe „−“ und „+“ von `voltgate-stepper` */
  decrease: string;
  increase: string;
  /** Einzelner Balken von `voltgate-phase-bars` ohne Phasenwerte und sein Hinweis */
  maxPhase: string;
  phaseEstimated: string;
  /** Hinweis von `voltgate-strategy-target readonly` */
  readOnly: string;
}

const texts: UiTexts = {
  themeToggle: "Light or dark",
  back: "Back",
  close: "Close",
  decrease: "Decrease",
  increase: "Increase",
  maxPhase: "max. phase",
  phaseEstimated: "estimated, no phase values",
  readOnly: "Only an admin or users with access can change this.",
};

export function uiTexts(): Readonly<UiTexts> {
  return texts;
}

/** Setzt Texte der Bausteine, z. B. nach einem Sprachwechsel */
export function setUiTexts(change: Partial<UiTexts>): void {
  Object.assign(texts, change);
}
