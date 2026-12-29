// „Technische Details“ unter einem Fehlertext: Code und technische Meldung zum Aufklappen (→ ADR-021).
// Die Meldung kann von einem fremden Server stammen und erscheint nur als Text. Das Element steht neben
// dem Absatz mit dem Fehlertext, nicht darin (`<details>` in `<p>` ist ungültiges HTML).
import type { ErrorResponse } from "@voltgate/sdk/schema";
import { css, html, nothing } from "lit";
import { t } from "./store.js";

export const technicalDetailsStyles = css`
  .technical {
    color: var(--voltgate-color-muted);
    font-size: var(--voltgate-font-size-hint);
  }
  .technical summary {
    width: fit-content;
    cursor: pointer;
  }
  .technical summary:focus-visible {
    outline: 3px solid var(--voltgate-color-focus-ring);
  }
  .technical p {
    margin: var(--voltgate-space-1) 0 0;
    overflow-wrap: anywhere;
  }
  @media (pointer: coarse) {
    .technical summary {
      line-height: var(--voltgate-layout-touch);
    }
  }
`;

export function technicalDetails(error: ErrorResponse | null) {
  if (!error) return nothing;
  const text = [error.code, error.message].filter(Boolean).join(" · ");
  return html`<details class="technical" data-testid="error-details">
    <summary>${t("shell.error.technical")}</summary>
    <p>${text}</p>
  </details>`;
}
