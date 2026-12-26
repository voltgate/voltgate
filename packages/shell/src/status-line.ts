// Rückmeldung zu einem Update als Zeile in der Karte: Icon in Textfarbe und Text; `spin` dreht das Icon,
// solange es läuft (Karte „Update“ der Einstellungen und Karte „Version“ eines Addons)
import { css, html } from "lit";

export interface StatusLine {
  icon: string;
  text: string;
  testId: string;
  spin?: boolean;
}

export const statusLineStyles = css`
  .status {
    display: flex;
    align-items: center;
    gap: var(--voltgate-space-2);
    margin: 0;
    font-size: var(--voltgate-font-size-sm);
  }
`;

export function statusLine({ icon, text, testId, spin = false }: StatusLine) {
  return html`<p class="status" role="status" data-testid=${testId}>
    <voltgate-icon name=${icon} size="16" ?spin=${spin}></voltgate-icon>
    <span>${text}</span>
  </p>`;
}

/** Update läuft (drehendes Icon) bzw. ist fertig (Haken) */
export function updateLine(text: string, done: boolean, testId: string) {
  return statusLine({ icon: done ? "check" : "refresh", text, testId, spin: !done });
}
