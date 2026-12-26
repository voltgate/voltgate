// Werte aus Formularen (FormData liefert string oder File) und Absenden mit Enter
import { html } from "lit";

/** Textwert eines Feldes; fehlende Felder und Dateien ergeben "" */
export function formText(data: FormData, name: string): string {
  const value = data.get(name);
  return typeof value === "string" ? value : "";
}

/**
 * Enter in einem Feld sendet das Formular ab: Bei mehreren Feldern verlangt der Browser dafür einen
 * echten Submit-Knopf, `voltgate-button` zählt nicht. Gesperrt (`busy`) sendet Enter nicht noch einmal.
 */
export function submitOnEnter(busy: boolean) {
  return html`<input type="submit" hidden ?disabled=${busy} />`;
}

/**
 * Für Formulare, die etwas anlegen und erst nach dem Neuladen der Seite schließen (`@keydown`):
 * gedrückt gehaltenes Enter legt nichts doppelt an
 */
export function ignoreHeldEnter(event: KeyboardEvent): void {
  if (event.key === "Enter" && event.repeat) event.preventDefault();
}
