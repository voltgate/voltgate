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
  /** Hinweis unter L1–L3, wenn die Werte aus den Geräten abgeleitet sind */
  phasesDerived: string;
  /** Hinweis von `voltgate-strategy-target readonly` */
  readOnly: string;
  /** Tagesachse (`dayAxis`) über zwei Tage */
  today: string;
  tomorrow: string;
  /** Umschalter `daysSwitch` und sein Name für Screenreader */
  oneDay: string;
  twoDays: string;
  period: string;
  /** Stern am Icon von `voltgate-device-row` */
  favorite: string;
  /** `voltgate-outlook-chart`: Name für Screenreader, Tooltip ohne Strategie bzw. Preis, Einheit */
  outlookChart: string;
  outlookNone: string;
  outlookNoPrice: string;
  priceUnit: string;
  /** `voltgate-outlook-chart`: PV im Tooltip und Hinweis in der Schraffur ohne bekannte Preise */
  outlookPv: string;
  outlookPending: string;
}

const texts: UiTexts = {
  themeToggle: "Light or dark",
  back: "Back",
  close: "Close",
  decrease: "Decrease",
  increase: "Increase",
  maxPhase: "max. phase",
  phaseEstimated: "estimated, no phase values",
  phasesDerived: "estimated from the devices",
  readOnly: "Only an admin or users with access can change this.",
  today: "Today",
  tomorrow: "Tomorrow",
  oneDay: "1 day",
  twoDays: "2 days",
  period: "Period",
  favorite: "Favorite",
  outlookChart: "Preview of the next 24 h",
  outlookNone: "no strategy",
  outlookNoPrice: "no price",
  priceUnit: "ct/kWh",
  outlookPv: "PV forecast",
  outlookPending: "Prices not known yet",
};

export function uiTexts(): Readonly<UiTexts> {
  return texts;
}

/** Setzt Texte der Bausteine, z. B. nach einem Sprachwechsel */
export function setUiTexts(change: Partial<UiTexts>): void {
  Object.assign(texts, change);
}
