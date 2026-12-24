// Hinweis ohne „Schalten erlauben“ in Vorschau und Strategien des Gerätedetails: Admin mit Knopf,
// der den Schalter in der Karte „Gerät“ fokussiert (`voltgate-focus-switchable`), sonst nur Text.
import { html, nothing } from "lit";
import { t } from "../../store.js";

/** Art des Hinweises; `null` = keiner */
export type LockHint = "admin" | "user" | null;

/** Banner mit `data-testid`; `host` sendet das Ereignis zum Fokussieren */
export function lockBanner(lock: LockHint, testId: string, host: EventTarget) {
  if (!lock) return nothing;
  const focus = () =>
    host.dispatchEvent(new Event("voltgate-focus-switchable", { bubbles: true, composed: true }));
  const action =
    lock === "admin"
      ? html`<voltgate-button size="sm" @click=${focus}
          >${t("shell.devices.lock.toSwitchable")}</voltgate-button
        >`
      : html`<span class="muted">${t("shell.devices.lock.user")}</span>`;
  return html`<voltgate-banner variant="info" data-testid=${testId}>
    ${t("shell.devices.lock.text")} ${action}
  </voltgate-banner>`;
}
